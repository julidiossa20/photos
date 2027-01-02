package dev.photos.starter.notify;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collection;
import java.util.Collections;
import java.util.Date;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * Pure reminder rules shared by the web-triggered and background sync: validation, local times, dedupe and the
 * diff against the stored set. No Android or org.json types, so it runs in plain JVM tests.
 */
final class ReminderPlan {
    static final int MAX_REMINDERS = 200;
    static final long HORIZON = 400L * 24 * 60 * 60 * 1000;
    /** A stored alarm that Doze delayed past its time is kept (and fires on re-arm) for this long. */
    static final long LATE_GRACE = 12L * 60 * 60 * 1000;

    private ReminderPlan() {}

    static final class Item {
        final String key;
        final String category;
        final String title;
        final String body;
        final long at;

        Item(String key, String category, String title, String body, long at) {
            this.key = key;
            this.category = category;
            this.title = title;
            this.body = body;
            this.at = at;
        }

        boolean sameAs(Item other) {
            return other != null && key.equals(other.key) && category.equals(other.category) &&
                title.equals(other.title) && body.equals(other.body) && at == other.at;
        }
    }

    static final class Result {
        final List<Item> next;
        final List<String> removed;
        final int added;
        final int changed;

        Result(List<Item> next, List<String> removed, int added, int changed) {
            this.next = next;
            this.removed = removed;
            this.added = added;
            this.changed = changed;
        }
    }

    /** Returns a trimmed item, or null when a field is missing, too long or of an unknown category. */
    static Item sanitize(
        String key,
        String category,
        String title,
        String body,
        long at,
        Collection<String> categories
    ) {
        String cleanKey = key == null ? "" : key.trim();
        String cleanTitle = title == null ? "" : title.trim();
        String cleanBody = body == null ? "" : body.trim();
        if (cleanKey.isEmpty() || cleanKey.length() > 128 || category == null || !categories.contains(category)) {
            return null;
        }
        if (cleanTitle.isEmpty() || cleanTitle.length() > 200 || cleanBody.length() > 1000 || at < 0) return null;
        return new Item(cleanKey, category, cleanTitle, cleanBody, at);
    }

    /**
     * Computes the new set: past or too distant items are dropped, duplicated keys keep the earliest time and the
     * nearest reminders win when there are too many. Stored keys missing from the result must be cancelled. A past
     * item survives only while the same alarm is still pending (not fired yet), so nothing is shown twice.
     */
    static Result diff(List<Item> current, List<Item> incoming, long now) {
        Map<String, Item> stored = new LinkedHashMap<>();
        for (Item item : current) if (item != null) stored.put(item.key, item);
        Map<String, Item> unique = new LinkedHashMap<>();
        for (Item item : incoming) {
            if (item == null || item.at > now + HORIZON) continue;
            if (item.at < now) {
                Item pending = stored.get(item.key);
                if (pending == null || pending.at != item.at || item.at < now - LATE_GRACE) continue;
            }
            Item previous = unique.get(item.key);
            if (previous == null || item.at < previous.at) unique.put(item.key, item);
        }
        List<Item> next = new ArrayList<>(unique.values());
        Collections.sort(next, (a, b) -> a.at != b.at ? Long.compare(a.at, b.at) : a.key.compareTo(b.key));
        if (next.size() > MAX_REMINDERS) next = new ArrayList<>(next.subList(0, MAX_REMINDERS));
        Set<String> kept = new HashSet<>();
        int added = 0;
        int changed = 0;
        for (Item item : next) {
            kept.add(item.key);
            Item before = stored.get(item.key);
            if (before == null) added++;
            else if (!before.sameAs(item)) changed++;
        }
        List<String> removed = new ArrayList<>();
        for (String key : stored.keySet()) if (!kept.contains(key)) removed.add(key);
        return new Result(next, removed, added, changed);
    }

    /** Parses a floating wall-clock time (yyyy-MM-ddTHH:mm) in the given zone; -1 when invalid. */
    static long localTime(String text, TimeZone zone) {
        if (text == null || !text.matches("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}")) return -1;
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.ROOT);
        format.setLenient(false);
        format.setTimeZone(zone);
        try {
            return format.parse(text).getTime();
        } catch (ParseException error) {
            return -1;
        }
    }

    /** Moves a passed time to the same wall-clock time on the first later day. */
    static long rollForward(long at, long now, TimeZone zone) {
        if (at < 0 || at >= now) return at;
        Calendar calendar = Calendar.getInstance(zone, Locale.ROOT);
        calendar.setTimeInMillis(at);
        for (int guard = 0; guard < 800 && calendar.getTimeInMillis() < now; guard++) {
            calendar.add(Calendar.DAY_OF_MONTH, 1);
        }
        return calendar.getTimeInMillis();
    }

    /** Local time of a feed entry, rolled forward when the server allows it. */
    static long resolveFeedTime(String fireAt, boolean rollForward, long now, TimeZone zone) {
        long at = localTime(fireAt, zone);
        return rollForward ? rollForward(at, now, zone) : at;
    }

    static String today(long now, TimeZone zone) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT);
        format.setTimeZone(zone);
        return format.format(new Date(now));
    }

    static int notificationId(String key) {
        return 100_000 + (key.hashCode() & 0x3fffffff) % 1_000_000;
    }
}
