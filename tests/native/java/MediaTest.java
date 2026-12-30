package app.bloodscroll;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

/** Native MIME + range regression: extensionless TDLib downloads, no Android APIs. */
public final class MediaTest {
    private static final List<String> failures = new ArrayList<>();

    private static void eq(String name, Object actual, Object expected) {
        if (actual == null ? expected != null : !actual.equals(expected))
            failures.add(name + ": " + actual + " != " + expected);
    }

    private static void check(String name, boolean ok) {
        if (!ok) failures.add(name);
    }

    private static byte[] head(int... prefix) {
        byte[] b = new byte[16];
        for (int i = 0; i < prefix.length; i++) b[i] = (byte) prefix[i];
        return b;
    }

    private static void sniff() {
        eq("jpeg", MediaMime.sniff(head(0xFF, 0xD8, 0xFF, 0xE0), 16), "image/jpeg");
        eq("png", MediaMime.sniff(head(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A), 16), "image/png");
        eq("gif87", MediaMime.sniff(head(0x47, 0x49, 0x46, 0x38, 0x37, 0x61), 16), "image/gif");
        eq("gif89", MediaMime.sniff(head(0x47, 0x49, 0x46, 0x38, 0x39, 0x61), 16), "image/gif");
        eq("webp", MediaMime.sniff(head(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50), 16), "image/webp");
        eq("ogg", MediaMime.sniff(head(0x4F, 0x67, 0x67, 0x53), 16), "audio/ogg");
        eq("webm", MediaMime.sniff(head(0x1A, 0x45, 0xDF, 0xA3), 16), "video/webm");
        eq("mp4-ftyp", MediaMime.sniff(head(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6F, 0x6D), 16), "video/mp4");
        eq("mp3-id3", MediaMime.sniff(head(0x49, 0x44, 0x33), 16), "audio/mpeg");
        eq("mp3-frame", MediaMime.sniff(head(0xFF, 0xFB), 16), "audio/mpeg");
        eq("unknown", MediaMime.sniff(head(0, 1, 2, 3), 16), null);
        eq("empty", MediaMime.sniff(new byte[16], 0), null);
        // Short reads: guards must not misfire on partial heads.
        eq("short-jpeg", MediaMime.sniff(head(0xFF, 0xD8), 2), null);
        eq("short-png", MediaMime.sniff(head(0x89, 0x50, 0x4E, 0x47), 4), null);
        eq("short-webp", MediaMime.sniff(head(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0), 8), null);
        eq("short-ftyp", MediaMime.sniff(head(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70), 8), null);
        eq("riff-not-webp", MediaMime.sniff(head(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20), 16), null);
        eq("ftyp-offset", MediaMime.sniff(head(0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0, 0, 0, 0, 0), 16), null);
    }

    private static void ranges(File file, long size) throws IOException {
        // No range: whole file.
        try (MediaStream s = new MediaStream(file, null)) {
            eq("full-length", s.length, size);
        }
        // Single range.
        try (MediaStream s = new MediaStream(file, "bytes=2-5")) {
            eq("range-length", s.length, 4L);
            eq("range-header", s.contentRange, "bytes 2-5/" + size);
            byte[] b = new byte[8];
            int n = s.read(b, 0, 8);
            eq("range-read", n, 4);
            eq("range-first-byte", b[0], (byte) 2);
            eq("range-eof", s.read(), -1);
        }
        // Open-ended range.
        try (MediaStream s = new MediaStream(file, "bytes=10-")) {
            eq("open-length", s.length, size - 10);
        }
        // Suffix range.
        try (MediaStream s = new MediaStream(file, "bytes=-4")) {
            eq("suffix-length", s.length, 4L);
            eq("suffix-header", s.contentRange, "bytes " + (size - 4) + "-" + (size - 1) + "/" + size);
        }
        // Suffix larger than the file clamps to the whole file.
        try (MediaStream s = new MediaStream(file, "bytes=-9999")) {
            eq("suffix-clamp", s.length, size);
        }
        // End clamped to size-1.
        try (MediaStream s = new MediaStream(file, "bytes=0-9999")) {
            eq("end-clamp", s.length, size);
        }
        // Unsatisfiable: must be 416, not a fatal 404.
        try {
            new MediaStream(file, "bytes=" + (size + 5) + "-").close();
            failures.add("unsatisfiable-start: no exception");
        } catch (MediaStream.RangeNotSatisfiable e) {
            eq("unsatisfiable-size", e.size, size);
        }
        try {
            new MediaStream(file, "bytes=8-2").close();
            failures.add("reversed-range: no exception");
        } catch (MediaStream.RangeNotSatisfiable ignored) {
        }
        // Invalid/multi-range: caller falls back to the whole file (200).
        for (String bad : new String[]{"bytes=0-1,5-6", "items=0-1", "bytes=abc", "bytes=-", "bytes=1-2-3"}) {
            try {
                new MediaStream(file, bad).close();
                failures.add("invalid-range accepted: " + bad);
            } catch (IllegalArgumentException ignored) {
            }
        }
    }

    private static void resolve(File root) throws IOException {
        File inside = new File(root, "12345");
        eq("resolve-ok", MediaStream.resolve(root, inside.getPath()).getName(), "12345");
        for (String bad : new String[]{
                new File(root.getParentFile(), "outside").getPath(),
                root.getPath() + File.separator + ".." + File.separator + "outside",
                new File(root, "missing").getPath()}) {
            try {
                MediaStream.resolve(root, bad);
                failures.add("resolve accepted: " + bad);
            } catch (FileNotFoundException ignored) {
            }
        }
    }

    public static void main(String[] args) throws Exception {
        sniff();
        File dir = Files.createTempDirectory("bs-media").toFile();
        File file = new File(dir, "12345"); // extensionless, like a TDLib download
        byte[] data = new byte[64];
        for (int i = 0; i < data.length; i++) data[i] = (byte) i;
        Files.write(file.toPath(), data);
        ranges(file, data.length);
        resolve(dir);
        file.delete();
        dir.delete();
        if (!failures.isEmpty()) {
            failures.forEach(f -> System.err.println(f));
            System.exit(1);
        }
        System.out.println("MediaMime+MediaStream: all checks passed");
    }
}