using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: DefaultDllImportSearchPaths(DllImportSearchPath.AssemblyDirectory | DllImportSearchPath.System32)]

namespace BloodScroll;

internal sealed class MainWindow : Form
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        using var instance = new Mutex(true, @"Local\BloodScroll", out var first);
        if (first) Application.Run(new MainWindow());
        else MessageBox.Show("BloodScroll is already open.", "BloodScroll");
    }

    private const int WM_NCHITTEST = 0x0084;
    private const int WM_NCLBUTTONDOWN = 0x00A1;
    private const int HTCLIENT = 1;
    private const int HTCAPTION = 2;

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();
    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    private readonly WebView2 view = new() { Dock = DockStyle.Fill, AllowExternalDrop = false };
    private readonly string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BloodScroll");
    private TdClient? client;
    private bool closing;

    private MainWindow()
    {
        Text = "BloodScroll";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1080, 800);
        MinimumSize = new Size(380, 480);
        BackColor = Color.FromArgb(16, 12, 16);
        DoubleBuffered = true;
        Controls.Add(view);
        Shown += Start;
        FormClosing += Stop;
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        MaximizedBounds = Screen.FromControl(this).WorkingArea;
    }

    protected override void OnLocationChanged(EventArgs e)
    {
        base.OnLocationChanged(e);
        if (WindowState == FormWindowState.Normal) MaximizedBounds = Screen.FromControl(this).WorkingArea;
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_NCHITTEST)
        {
            base.WndProc(ref m);
            if ((int)m.Result == HTCLIENT)
            {
                var point = PointToClient(Cursor.Position);
                const int edge = 7;
                bool left = point.X < edge, right = point.X > ClientSize.Width - edge;
                bool top = point.Y < edge && point.X < ClientSize.Width - 150;
                bool bottom = point.Y > ClientSize.Height - edge;
                int hit = 0;
                if (top && left) hit = 13;
                else if (top && right) hit = 14;
                else if (bottom && left) hit = 16;
                else if (bottom && right) hit = 17;
                else if (left) hit = 10;
                else if (right) hit = 11;
                else if (top) hit = 12;
                else if (bottom) hit = 15;
                if (hit != 0) m.Result = (IntPtr)hit;
            }
            return;
        }
        base.WndProc(ref m);
    }

    private bool HandleWindowCommand(string json)
    {
        try
        {
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("@type", out var type) || type.GetString() != "windowCommand" ||
                !root.TryGetProperty("action", out var action)) return false;
            switch (action.GetString())
            {
                case "drag":
                    ReleaseCapture();
                    SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
                    break;
                case "minimize": WindowState = FormWindowState.Minimized; break;
                case "maximize":
                    WindowState = WindowState == FormWindowState.Maximized
                        ? FormWindowState.Normal : FormWindowState.Maximized;
                    break;
                case "close": Close(); break;
            }
            return true;
        }
        catch (JsonException) { return false; }
    }

    private async void Start(object? sender, EventArgs args)
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(data, "WebView2"));
            if (closing) return;
            await view.EnsureCoreWebView2Async(env);
            if (closing) return;
            view.DefaultBackgroundColor = Color.FromArgb(16, 12, 16);
            var web = view.CoreWebView2;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.AreDevToolsEnabled = false;
            // Keep native copy/paste for inputs and links; posts provide their own menu.
            web.Settings.AreDefaultContextMenusEnabled = true;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.IsPasswordAutosaveEnabled = false;
            web.Settings.IsGeneralAutofillEnabled = false;
            web.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            web.DownloadStarting += (_, e) => e.Cancel = true;
            web.FrameNavigationStarting += (_, e) => e.Cancel = true;
            web.NavigationStarting += (_, e) =>
            {
                if (IsApp(e.Uri)) return;
                e.Cancel = true;
                if (e.IsUserInitiated) OpenExternal(e.Uri);
            };
            web.NewWindowRequested += (_, e) =>
            {
                e.Handled = true;
                if (e.IsUserInitiated) OpenExternal(e.Uri);
            };

            var ui = SynchronizationContext.Current!;
            client = new TdClient(data, json => ui.Post(_ =>
            {
                if (!closing && IsApp(web.Source)) web.PostWebMessageAsString(json);
            }, null));
            client.Initialize();
            var resources = new LocalResources(env, client.Files);
            web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            web.WebResourceRequested += resources.Handle;
            web.WebMessageReceived += (_, e) =>
            {
                if (closing || !IsApp(e.Source) || !IsApp(web.Source)) return;
                try
                {
                    var message = e.TryGetWebMessageAsString();
                    if (!HandleWindowCommand(message)) client.Send(message);
                }
                catch (ArgumentException) { /* Only strings are part of the bridge. */ }
            };
            await web.AddScriptToExecuteOnDocumentCreatedAsync("""
                if (window === top) chrome.webview.addEventListener('message', e => window.receiveTD(e.data));
                """);
            if (!closing) web.Navigate(LocalResources.Home);
        }
        catch (Exception ex)
        {
            if (closing) return;
            var error = ex switch
            {
                WebView2RuntimeNotFoundException => "Install Microsoft Edge WebView2 Evergreen Runtime and reopen BloodScroll.",
                DllNotFoundException => "Extract the entire zip, including tdjson.dll. Install the Microsoft Visual C++ x64 Redistributable if needed.",
                _ => ex.Message
            };
            MessageBox.Show(this, error, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private static bool IsApp(string url) => url == LocalResources.Home || url.StartsWith(LocalResources.Home + "#", StringComparison.Ordinal);

    private static void OpenExternal(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https") ||
            uri.Host is "app.bloodscroll.local" or "media.bloodscroll.local") return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { MessageBox.Show("No browser could open this link.", "BloodScroll"); }
    }

    private async void Stop(object? sender, FormClosingEventArgs e)
    {
        e.Cancel = true;
        if (closing) return;
        closing = true;
        Hide();
        if (client != null) await client.StopAsync();
        FormClosing -= Stop;
        BeginInvoke(Close);
    }
}
