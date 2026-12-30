using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace BloodScroll;

internal sealed class TdClient(string dataDirectory, Action<string> deliver)
{
    private const string Library = "tdjson.dll";
    [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
    private static extern int td_create_client_id();
    [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
    private static extern void td_send(int id, [MarshalAs(UnmanagedType.LPUTF8Str)] string json);
    [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
    private static extern IntPtr td_receive(double timeout);
    [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
    private static extern IntPtr td_execute([MarshalAs(UnmanagedType.LPUTF8Str)] string json);

    public string Files { get; } = Path.Combine(dataDirectory, "files");
    private readonly string database = Path.Combine(dataDirectory, "database");
    private int id;
    private Task receiver = Task.CompletedTask;
    private volatile bool stopping;

    public void Initialize()
    {
        Directory.CreateDirectory(Files);
        Directory.CreateDirectory(database);
        td_execute("""{"@type":"setLogVerbosityLevel","new_verbosity_level":0}""");
    }

    public void Send(string json)
    {
        if (stopping) return;
        try
        {
            if (JsonNode.Parse(json) is not JsonObject request ||
                request["@type"] is not JsonValue type || !type.TryGetValue<string>(out var method)) return;
            if (method == "setTdlibParameters")
            {
                request["database_directory"] = database;
                request["files_directory"] = Files;
            }
            // Re-serialize the parsed object so duplicate keys cannot override native fields.
            json = request.ToJsonString();
        }
        catch (Exception ex) when (ex is JsonException or ArgumentException) { return; }

        if (receiver.IsCompleted)
        {
            id = td_create_client_id();
            receiver = Task.Run(Receive);
        }
        td_send(id, json);
    }

    private void Receive()
    {
        // TDLib has one receive queue; copy each UTF-8 result before the next call.
        while (true)
        {
            var json = Marshal.PtrToStringUTF8(td_receive(0.5));
            if (json is null) continue;
            if (!stopping) deliver(json);
            if (!json.Contains("authorizationStateClosed", StringComparison.Ordinal)) continue;
            using var message = JsonDocument.Parse(json);
            if (message.RootElement.GetProperty("@type").GetString() == "updateAuthorizationState" &&
                message.RootElement.GetProperty("authorization_state").GetProperty("@type").GetString() == "authorizationStateClosed") return;
        }
    }

    public async Task StopAsync()
    {
        stopping = true;
        if (receiver.IsCompleted) return;
        td_send(id, """{"@type":"close"}""");
        await Task.WhenAny(receiver, Task.Delay(TimeSpan.FromSeconds(10)));
    }
}
