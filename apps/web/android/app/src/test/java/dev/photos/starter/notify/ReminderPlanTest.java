package dev.photos.starter.notify;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.TimeZone;
import org.junit.Test;

public class ReminderPlanTest {
    private static final List<String> CATEGORIES = Arrays.asList("bills", "documents", "calendar");
    private static final TimeZone MADRID = TimeZone.getTimeZone("Europe/Madrid");
    private static final long HOUR = 60L * 60 * 1000;
    private static final long NOW = ReminderPlan.localTime("2027-01-10T10:00", MADRID);

    private static ReminderPlan.Item item(String key, long at) {
        return new ReminderPlan.Item(key, "bills", "Factura", "Luz vence hoy.", at);
    }

    private static List<String> keys(List<ReminderPlan.Item> items) {
        List<String> keys = new ArrayList<>();
        for (ReminderPlan.Item item : items) keys.add(item.key);
        return keys;
    }

    @Test
    public void diffCancelsRemovedKeysAndCountsAddedAndChanged() {
        List<ReminderPlan.Item> stored = Arrays.asList(
            item("bill:a:due", NOW + HOUR),
            item("bill:paid:due", NOW + 2 * HOUR),
            item("event:e", NOW + 3 * HOUR)
        );
        List<ReminderPlan.Item> incoming = Arrays.asList(
            item("event:e", NOW + 4 * HOUR),
            item("bill:a:due", NOW + HOUR),
            item("document:d:expiry", NOW + 5 * HOUR)
        );
        ReminderPlan.Result result = ReminderPlan.diff(stored, incoming, NOW);
        assertEquals(Arrays.asList("bill:a:due", "event:e", "document:d:expiry"), keys(result.next));
        assertEquals(Collections.singletonList("bill:paid:due"), result.removed);
        assertEquals(1, result.added);
        assertEquals(1, result.changed);
    }

    @Test
    public void diffDedupesByKeyKeepingTheEarliestAndSkipsPastOrDistantItems() {
        List<ReminderPlan.Item> incoming = Arrays.asList(
            item("bill:a:due", NOW + 5 * HOUR),
            item("bill:a:due", NOW + HOUR),
            item("bill:old:due", NOW - HOUR),
            item("bill:far:due", NOW + ReminderPlan.HORIZON + HOUR)
        );
        ReminderPlan.Result result = ReminderPlan.diff(Collections.<ReminderPlan.Item>emptyList(), incoming, NOW);
        assertEquals(1, result.next.size());
        assertEquals(NOW + HOUR, result.next.get(0).at);
        ReminderPlan.Result again = ReminderPlan.diff(result.next, incoming, NOW);
        assertEquals(0, again.added + again.changed + again.removed.size());
    }

    @Test
    public void pastItemSurvivesOnlyWhileItsAlarmIsPending() {
        ReminderPlan.Item late = item("bill:a:due", NOW - HOUR);
        List<ReminderPlan.Item> incoming = Collections.singletonList(late);
        assertEquals(1, ReminderPlan.diff(Collections.singletonList(late), incoming, NOW).next.size());
        // Already fired (no longer stored): it must not be shown twice.
        assertEquals(0, ReminderPlan.diff(Collections.<ReminderPlan.Item>emptyList(), incoming, NOW).next.size());
        ReminderPlan.Item stale = item("bill:a:due", NOW - ReminderPlan.LATE_GRACE - HOUR);
        assertEquals(
            Collections.singletonList("bill:a:due"),
            ReminderPlan.diff(Collections.singletonList(stale), Collections.singletonList(stale), NOW).removed
        );
    }

    @Test
    public void diffKeepsTheNearestRemindersWithinTheLimit() {
        List<ReminderPlan.Item> incoming = new ArrayList<>();
        for (int index = ReminderPlan.MAX_REMINDERS + 10; index > 0; index--) {
            incoming.add(item("event:" + index, NOW + index * HOUR));
        }
        ReminderPlan.Result result = ReminderPlan.diff(Collections.<ReminderPlan.Item>emptyList(), incoming, NOW);
        assertEquals(ReminderPlan.MAX_REMINDERS, result.next.size());
        assertEquals("event:1", result.next.get(0).key);
    }

    @Test
    public void sanitizeRejectsInvalidFields() {
        assertNull(ReminderPlan.sanitize(" ", "bills", "Título", "", 1, CATEGORIES));
        assertNull(ReminderPlan.sanitize("k", "uploads", "Título", "", 1, CATEGORIES));
        assertNull(ReminderPlan.sanitize("k", "bills", " ", "", 1, CATEGORIES));
        assertNull(ReminderPlan.sanitize("k", "bills", "Título", "", -1, CATEGORIES));
        assertEquals("k", ReminderPlan.sanitize(" k ", "bills", "Título", "", 1, CATEGORIES).key);
    }

    @Test
    public void feedTimesAreLocalAndOverdueOnesRollToTheNextDay() {
        assertEquals(-1, ReminderPlan.localTime("2027-02-30T09:00", MADRID));
        assertEquals(-1, ReminderPlan.localTime("2027-01-10T09:00Z", MADRID));
        long nine = ReminderPlan.localTime("2027-01-10T09:00", MADRID);
        assertEquals(NOW - HOUR, nine);
        assertEquals(nine, ReminderPlan.resolveFeedTime("2027-01-10T09:00", false, NOW, MADRID));
        assertEquals(
            ReminderPlan.localTime("2027-01-11T09:00", MADRID),
            ReminderPlan.resolveFeedTime("2027-01-10T09:00", true, NOW, MADRID)
        );
        // Across the daylight-saving change the wall-clock time is kept.
        long beforeShift = ReminderPlan.localTime("2027-03-27T09:00", MADRID);
        assertEquals(
            ReminderPlan.localTime("2027-03-28T09:00", MADRID),
            ReminderPlan.rollForward(beforeShift, beforeShift + HOUR, MADRID)
        );
        assertEquals("2027-01-10", ReminderPlan.today(NOW, MADRID));
    }
}
