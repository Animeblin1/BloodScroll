package app.bloodscroll;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Serves single byte ranges for video seeking without buffering entire files. */
final class MediaStream extends InputStream {
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");
    private final FileInputStream stream;
    private long remaining;
    final long length;
    final String contentRange;

    static File resolve(File root, String path) throws IOException {
        File requested = new File(path);
        File file = requested.getCanonicalFile();
        if (!requested.isAbsolute() || !file.getPath().startsWith(root.getCanonicalPath() + File.separator)
                || !file.isFile()) throw new FileNotFoundException();
        return file;
    }

    /** Unsatisfiable single range: answer 416, not a fatal 404. */
    static final class RangeNotSatisfiable extends IOException {
        final long size;
        RangeNotSatisfiable(long size) { this.size = size; }
    }

    MediaStream(File file, String range) throws IOException {
        long size = file.length();
        long start = 0, end = size - 1;
        if (range != null) {
            Matcher match = RANGE.matcher(range);
            if (!match.matches()) throw new IllegalArgumentException();
            if (match.group(1).isEmpty()) {
                start = Math.max(0, size - Long.parseLong(match.group(2)));
            } else {
                start = Long.parseLong(match.group(1));
                if (!match.group(2).isEmpty()) end = Math.min(end, Long.parseLong(match.group(2)));
            }
            if (start > end) throw new RangeNotSatisfiable(size);
        }
        length = remaining = end - start + 1;
        contentRange = "bytes " + start + "-" + end + "/" + size;
        stream = new FileInputStream(file);
        try {
            stream.getChannel().position(start);
        } catch (IOException e) {
            stream.close();
            throw e;
        }
    }

    @Override public int read(byte[] bytes, int offset, int count) throws IOException {
        if (count == 0) return 0;
        if (remaining == 0) return -1;
        int n = stream.read(bytes, offset, (int) Math.min(remaining, count));
        if (n > 0) remaining -= n;
        return n;
    }

    @Override public int read() throws IOException {
        if (remaining == 0) return -1;
        int value = stream.read();
        if (value >= 0) remaining--;
        return value;
    }

    @Override public int available() { return (int) Math.min(Integer.MAX_VALUE, remaining); }
    @Override public void close() throws IOException { stream.close(); }
}
