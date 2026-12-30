using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32.SafeHandles;

namespace BloodScroll;

internal sealed class LocalResources(CoreWebView2Environment environment, string files)
{
    private const string App = "https://app.bloodscroll.local";
    private const string Media = "https://media.bloodscroll.local";
    public const string Home = App + "/index.html";
    private const string Policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob: " + Media + "; media-src blob: " + Media + "; font-src 'self' data:; " +
        "connect-src 'self' blob: " + Media + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

    private static readonly Dictionary<string, string> Assets = typeof(LocalResources).Assembly
        .GetManifestResourceNames().Where(name => name.StartsWith("Web/", StringComparison.Ordinal))
        .ToDictionary(name => name[4..].Replace('\\', '/'), StringComparer.Ordinal);

    public void Handle(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var request = e.Request;
        try
        {
            var url = new Uri(request.Uri);
            if (request.Method == "GET" && url.GetLeftPart(UriPartial.Authority) == App)
            {
                var path = Uri.UnescapeDataString(url.AbsolutePath[1..]);
                var type = Path.GetExtension(path).ToLowerInvariant() switch
                {
                    ".html" => "text/html; charset=utf-8",
                    ".js" or ".mjs" => "text/javascript; charset=utf-8",
                    ".css" => "text/css; charset=utf-8",
                    ".json" => "application/json",
                    ".wasm" => "application/wasm",
                    ".svg" => "image/svg+xml",
                    ".woff" => "font/woff",
                    ".woff2" => "font/woff2",
                    ".ttf" => "font/ttf",
                    _ => MediaTypes.ExtensionType(path)
                };
                if (Assets.TryGetValue(path, out var name))
                {
                    var stream = typeof(LocalResources).Assembly.GetManifestResourceStream(name);
                    e.Response = environment.CreateWebResourceResponse(stream, 200, "OK",
                        $"Content-Type: {type}\r\nContent-Security-Policy: {Policy}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
                    return;
                }
            }
            // Suffix byte ranges aren't CORS-safelisted, so Chromium preflights them.
            if (request.Method == "OPTIONS" && url.GetLeftPart(UriPartial.Authority) == Media)
            {
                e.Response = environment.CreateWebResourceResponse(null, 204, "No Content",
                    $"Access-Control-Allow-Origin: {App}\r\nAccess-Control-Allow-Methods: GET\r\nAccess-Control-Allow-Headers: Range");
                return;
            }
            if (request.Method == "GET" && url.GetLeftPart(UriPartial.Authority) == Media)
            {
                var path = Uri.UnescapeDataString(url.AbsolutePath[1..]).Replace('/', '\\');
                var file = OpenMedia(files, path);
                if (file != null)
                {
                    var range = request.Headers.Contains("Range") ? request.Headers.GetHeader("Range") : null;
                    try { e.Response = Serve(file, MediaType(path, file), range); }
                    catch { file.Dispose(); throw; }
                    return;
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or FormatException or NotSupportedException) { }
        // Never let an unhandled request fall through to the filesystem or network.
        e.Response = environment.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store");
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder path, uint size, uint flags);

    internal static FileStream? OpenMedia(string directory, string path)
    {
        var root = Path.GetFullPath(directory) + Path.DirectorySeparatorChar;
        var normalized = Path.GetFullPath(path);
        if (!normalized.StartsWith(root, StringComparison.OrdinalIgnoreCase) ||
            normalized.AsSpan(root.Length).Contains(':')) return null;

        var file = File.Open(normalized, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        // Validate the opened handle too: junctions and symlinks can defeat string-only checks.
        var resolved = new StringBuilder(32768);
        var length = GetFinalPathNameByHandle(file.SafeFileHandle, resolved, (uint)resolved.Capacity, 0);
        if (length > 0 && length < resolved.Capacity &&
            resolved.ToString().StartsWith(@"\\?\" + root, StringComparison.OrdinalIgnoreCase)) return file;
        file.Dispose();
        return null;
    }

    private CoreWebView2WebResourceResponse Serve(FileStream file, string type, string? range)
    {
        var size = file.Length;
        var headers = $"Content-Type: {type}\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: {App}\r\n" +
            "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'\r\n";
        RangeItemHeaderValue? part = null;
        if (range != null && RangeHeaderValue.TryParse(range, out var ranges) && ranges.Unit == "bytes")
        {
            // RFC 7233: invalid or multi-range requests may be ignored; serve the whole file.
            if (ranges.Ranges.Count == 1) part = ranges.Ranges.First();
        }
        if (part == null)
            return environment.CreateWebResourceResponse(file, 200, "OK", headers + $"Content-Length: {size}");

        // Video playback seeks by byte offset. Serve a bounded chunk, not a whole movie in RAM.
        long start = part.From ?? Math.Max(0, size - part.To!.Value);
        long end = Math.Min(size - 1, part.From == null ? size - 1 : part.To ?? size - 1);
        if (start <= end)
        {
            const int maxChunk = 2 * 1024 * 1024;
            int count = (int)Math.Min(end - start + 1, maxChunk);
            var chunk = new byte[count];
            using (file)
            {
                file.Position = start;
                file.ReadExactly(chunk);
            }
            return environment.CreateWebResourceResponse(new MemoryStream(chunk), 206, "Partial Content",
                headers + $"Content-Range: bytes {start}-{start + count - 1}/{size}\r\nContent-Length: {count}");
        }
        file.Dispose();
        return environment.CreateWebResourceResponse(null, 416, "Range Not Satisfiable", headers + $"Content-Range: bytes */{size}");
    }

    // TDLib stores downloads by file id, often without a usable extension, so the
    // extension alone yields octet-stream and images/video fail to load. Sniff the
    // leading bytes (always at offset 0, even for a range request) to recover the type.
    private static string MediaType(string path, FileStream file)
    {
        var byExtension = MediaTypes.ExtensionType(path);
        if (byExtension != "application/octet-stream") return byExtension;
        Span<byte> head = stackalloc byte[16];
        int read;
        var position = file.Position;
        try { file.Position = 0; read = file.ReadAtLeast(head, 16, throwOnEndOfStream: false); }
        catch (IOException) { return byExtension; }
        finally { file.Position = position; }
        return MediaTypes.SniffType(head[..read]) ?? byExtension;
    }
}
