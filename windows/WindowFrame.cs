using System.Runtime.InteropServices;
using System.Text.Json;

namespace BloodScroll;

internal sealed partial class MainWindow
{
    private const int ThickFrame = 0x00040000, WsMaximizeBox = 0x10000, WsMinimizeBox = 0x20000, SystemMenu = 0x80000;
    private const int NcCalcSize = 0x83, GetMinMaxInfo = 0x24, SystemCommand = 0x112;
    private const int SizeWindow = 0xF000, MoveByCaption = 0xF012;
    private const int LeftEdge = 10, BottomRightEdge = 17;
    private const int CornerPreference = 33;
    private bool fullscreen, restoreMaximized;
    private Rectangle restoreBounds;
    private (bool Max, bool Full)? notified;
    private Point lastClick;
    private long lastClickTime;

    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern bool PostMessageW(IntPtr hwnd, int message, IntPtr wParam, IntPtr lParam);
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    [StructLayout(LayoutKind.Sequential)]
    private struct TrackBounds
    {
        public Point Reserved, MaxSize, MaxPosition, MinTrackSize, MaxTrackSize;
    }

    // Keep Windows' sizing loop, keyboard shortcuts and Snap, but draw the entire
    // client area ourselves. The border is interactive, not a band of padding.
    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.Style |= ThickFrame | WsMaximizeBox | WsMinimizeBox | SystemMenu;
            return cp;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        if (OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22000))
        {
            int round = 2;
            DwmSetWindowAttribute(Handle, CornerPreference, ref round, sizeof(int));
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == NcCalcSize)
        {
            m.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
        if (m.Msg == GetMinMaxInfo && m.LParam != IntPtr.Zero)
        {
            // Client-sized windows don't need the conventional overscan at maximization.
            var screen = Screen.FromHandle(m.HWnd);
            var area = fullscreen ? screen.Bounds : screen.WorkingArea;
            var limits = Marshal.PtrToStructure<TrackBounds>(m.LParam);
            limits.MaxPosition = new Point(area.Left - screen.Bounds.Left, area.Top - screen.Bounds.Top);
            limits.MaxSize = new Point(area.Width, area.Height);
            Marshal.StructureToPtr(limits, m.LParam, false);
        }
    }

    private void BeginResize(int edge)
    {
        if (fullscreen || WindowState != FormWindowState.Normal || edge is < LeftEdge or > BottomRightEdge) return;
        // HTLEFT..HTBOTTOMRIGHT (10..17) map to WMSZ_LEFT..WMSZ_BOTTOMRIGHT (1..8).
        BeginNonClientDrag(SizeWindow + (edge - LeftEdge + 1));
    }

    private void BeginTitleDrag()
    {
        if (fullscreen) return;
        // The native move loop consumes the pointer-up; a DOM dblclick is unreliable.
        var now = Environment.TickCount64;
        var point = Cursor.Position;
        var size = SystemInformation.DoubleClickSize;
        if (lastClickTime != 0 && now - lastClickTime <= SystemInformation.DoubleClickTime &&
            Math.Abs(point.X - lastClick.X) <= size.Width / 2 && Math.Abs(point.Y - lastClick.Y) <= size.Height / 2)
        {
            lastClickTime = 0;
            ToggleMaximize();
            return;
        }
        lastClick = point;
        lastClickTime = now;
        BeginNonClientDrag(MoveByCaption);
    }

    private void BeginNonClientDrag(int command)
    {
        var point = Cursor.Position;
        ReleaseCapture();
        // Don't enter a nested sizing loop inside a WebView2 COM callback.
        PostMessageW(Handle, SystemCommand, command, (point.X & 0xffff) | (point.Y << 16));
    }

    private void ToggleMaximize()
    {
        if (fullscreen) SetFullscreen(false);
        else WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
    }

    private void SetFullscreen(bool value)
    {
        if (fullscreen == value) return;
        if (value)
        {
            var screen = Screen.FromHandle(Handle);
            restoreMaximized = WindowState == FormWindowState.Maximized;
            restoreBounds = restoreMaximized ? RestoreBounds : Bounds;
            fullscreen = true;
            WindowState = FormWindowState.Normal;
            Bounds = screen.Bounds;
        }
        else
        {
            fullscreen = false;
            WindowState = FormWindowState.Normal;
            Bounds = restoreBounds;
            if (restoreMaximized) WindowState = FormWindowState.Maximized;
        }
        NotifyWindowState();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (IsHandleCreated && WindowState != FormWindowState.Minimized) NotifyWindowState();
    }

    private void NotifyWindowState(bool force = false)
    {
        if (closing || view?.CoreWebView2 is not { } web || !IsApp(web.Source)) return;
        bool maximized = WindowState == FormWindowState.Maximized;
        if (!force && notified == (maximized, fullscreen)) return;
        notified = (maximized, fullscreen);
        web.PostWebMessageAsJson(JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["@type"] = "windowState", ["maximized"] = maximized, ["fullscreen"] = fullscreen
        }));
    }
}
