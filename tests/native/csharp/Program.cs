using BloodScroll;

// Native MIME regression: magic bytes on extensionless TDLib downloads.
var failures = new List<string>();
void Check(string name, bool ok) { if (!ok) failures.Add(name); }
void Eq(string name, string? actual, string? expected) => Check($"{name}: {actual ?? "null"} != {expected ?? "null"}", actual == expected);

byte[] Bytes(params int[] v) => v.Select(x => (byte)x).ToArray();

// Real magic prefixes, padded to 16 bytes like a TDLib file head.
byte[] Head(params int[] prefix)
{
    var b = new byte[16];
    for (var i = 0; i < prefix.Length; i++) b[i] = (byte)prefix[i];
    return b;
}

Eq("jpeg", MediaTypes.SniffType(Head(0xFF, 0xD8, 0xFF, 0xE0)), "image/jpeg");
Eq("png", MediaTypes.SniffType(Head(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)), "image/png");
Eq("gif87", MediaTypes.SniffType(Head(0x47, 0x49, 0x46, 0x38, 0x37, 0x61)), "image/gif");
Eq("gif89", MediaTypes.SniffType(Head(0x47, 0x49, 0x46, 0x38, 0x39, 0x61)), "image/gif");
Eq("webp", MediaTypes.SniffType(Head(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50)), "image/webp");
Eq("ogg", MediaTypes.SniffType(Head(0x4F, 0x67, 0x67, 0x53)), "audio/ogg");
Eq("webm", MediaTypes.SniffType(Head(0x1A, 0x45, 0xDF, 0xA3)), "video/webm");
Eq("mp4-ftyp", MediaTypes.SniffType(Head(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6F, 0x6D)), "video/mp4");
Eq("mp3-id3", MediaTypes.SniffType(Head(0x49, 0x44, 0x33)), "audio/mpeg");
Eq("mp3-frame", MediaTypes.SniffType(Head(0xFF, 0xFB)), "audio/mpeg");
Eq("unknown", MediaTypes.SniffType(Head(0x00, 0x01, 0x02, 0x03)), null);
Eq("empty", MediaTypes.SniffType(Array.Empty<byte>()), null);

// Short files: guards must not read past the buffer or misfire.
Eq("short-jpeg", MediaTypes.SniffType(Bytes(0xFF, 0xD8)), null);
Eq("short-png", MediaTypes.SniffType(Bytes(0x89, 0x50, 0x4E, 0x47)), null);
Eq("short-webp-riff", MediaTypes.SniffType(Bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0)), null);
Eq("short-ftyp", MediaTypes.SniffType(Bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70)), null);
Eq("riff-not-webp", MediaTypes.SniffType(Head(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20)), null);
Eq("ftyp-offset", MediaTypes.SniffType(Head(0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0, 0, 0, 0, 0)), null);

// Extension mapping stays authoritative when present.
Eq("ext-png", MediaTypes.ExtensionType("/td/12345.png"), "image/png");
Eq("ext-mp4", MediaTypes.ExtensionType("/td/12345.MP4"), "video/mp4");
Eq("ext-none", MediaTypes.ExtensionType("/td/12345"), "application/octet-stream");
Eq("ext-dot", MediaTypes.ExtensionType("/td/12345."), "application/octet-stream");
Eq("ext-hidden", MediaTypes.ExtensionType("/td/.png"), "image/png");

// Extensionless file on disk: sniff recovers the type, position is restored.
var temp = Path.Combine(Path.GetTempPath(), "bs-mime-" + Guid.NewGuid().ToString("N"));
File.WriteAllBytes(temp, Head(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A));
using (var file = File.OpenRead(temp))
{
    file.Position = 5;
    Span<byte> head = stackalloc byte[16];
    var position = file.Position;
    file.Position = 0;
    var read = file.ReadAtLeast(head, 16, throwOnEndOfStream: false);
    file.Position = position;
    Eq("disk-sniff", MediaTypes.SniffType(head[..read]), "image/png");
    Check("position-restored", file.Position == 5);
}
File.Delete(temp);

if (failures.Count > 0)
{
    Console.Error.WriteLine(string.Join("\n", failures));
    return 1;
}
Console.WriteLine("MediaTypes: all checks passed");
return 0;