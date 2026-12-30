using System.Diagnostics;
using System.Runtime.InteropServices;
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

    private readonly WebView2 view = new() { Dock = DockStyle.Fill, AllowExternalDrop = false };
    private readonly string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BloodScroll");
    private TdClient? client;
    private bool closing;

    private MainWindow()
    {
        Text = "BloodScroll";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1080, 800);
        MinimumSize = new Size(380, 480);
        Controls.Add(view);
        Shown += Start;
        FormClosing += Stop;
    }

    private async void Start(object? sender, EventArgs args)
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(data, "WebView2"));
            if (closing) return;
            await view.EnsureCoreWebView2Async(env);
            if (closing) return;
            var web = view.CoreWebView2;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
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
                try { client.Send(e.TryGetWebMessageAsString()); }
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
