package com.stellfinder.app

import android.content.ContentProviderOperation
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime

/** Temporary calendar data for checking Samsung Now Brief, not a calendar sync feature. */
class CalendarHelper(context: Context) {
    private val resolver = context.applicationContext.contentResolver

    fun insertTestEvents() {
        val now = ZonedDateTime.now()
        val calendarId = getOrCreateCalendar(now.zone)
        val laterToday = now.plusHours(2)
        val tomorrowEvening = now.toLocalDate().plusDays(1).atTime(19, 0).atZone(now.zone)
        // Android requires all-day dates to be encoded as UTC midnights, with an exclusive end.
        val allDayStart = now.toLocalDate().plusDays(3).atStartOfDay(ZoneOffset.UTC)
        val events = listOf(
            eventValues(calendarId, "[테스트] 2시간 뒤 일정", laterToday, laterToday.plusHours(1)),
            eventValues(calendarId, "[테스트] 내일 오후 7시", tomorrowEvening, tomorrowEvening.plusHours(1)),
            eventValues(calendarId, "[테스트] 3일 뒤 종일 일정", allDayStart, allDayStart.plusDays(1), allDay = true),
        )
        // Re-running the test replaces only our marked test events, without accumulating copies.
        val operations = arrayListOf(
            ContentProviderOperation.newDelete(Events.CONTENT_URI)
                .withSelection(
                    "${Events.CALENDAR_ID} = ? AND ${Events.DESCRIPTION} = ? COLLATE NOCASE",
                    arrayOf(calendarId.toString(), TEST_DESCRIPTION),
                )
                .build(),
        )
        events.forEach { values ->
            operations += ContentProviderOperation.newInsert(Events.CONTENT_URI).withValues(values).build()
        }
        resolver.applyBatch(CalendarContract.AUTHORITY, operations)
    }

    fun clearTestCalendar(): Int = resolver.delete(
        syncAdapterUri(Calendars.CONTENT_URI),
        CALENDAR_SELECTION,
        calendarSelectionArgs(),
    )

    private fun getOrCreateCalendar(zone: ZoneId): Long {
        val values = ContentValues().apply {
            put(Calendars.VISIBLE, 1)
            put(Calendars.SYNC_EVENTS, 1)
            put(Calendars.CALENDAR_DISPLAY_NAME, CALENDAR_NAME)
        }
        resolver.query(
            Calendars.CONTENT_URI,
            arrayOf(Calendars._ID),
            CALENDAR_SELECTION,
            calendarSelectionArgs(),
            null,
        )?.use { cursor ->
            if (cursor.moveToFirst()) {
                val id = cursor.getLong(0)
                resolver.update(syncAdapterUri(ContentUris.withAppendedId(Calendars.CONTENT_URI, id)), values, null, null)
                return id
            }
        }
        values.apply {
            put(Calendars.ACCOUNT_NAME, ACCOUNT_NAME)
            put(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
            put(Calendars.NAME, CALENDAR_NAME)
            put(Calendars.CALENDAR_DISPLAY_NAME, CALENDAR_NAME)
            put(Calendars.CALENDAR_COLOR, Color.rgb(16, 43, 82))
            put(Calendars.CALENDAR_ACCESS_LEVEL, Calendars.CAL_ACCESS_OWNER)
            put(Calendars.OWNER_ACCOUNT, ACCOUNT_NAME)
            put(Calendars.CALENDAR_TIME_ZONE, zone.id)
        }
        val uri = checkNotNull(resolver.insert(syncAdapterUri(Calendars.CONTENT_URI), values)) {
            "Unable to create StellFinder test calendar"
        }
        return ContentUris.parseId(uri)
    }

    private fun eventValues(
        calendarId: Long,
        title: String,
        start: ZonedDateTime,
        end: ZonedDateTime,
        allDay: Boolean = false,
    ) = ContentValues().apply {
        put(Events.CALENDAR_ID, calendarId)
        put(Events.TITLE, title)
        put(Events.DESCRIPTION, TEST_DESCRIPTION)
        put(Events.DTSTART, start.toInstant().toEpochMilli())
        put(Events.DTEND, end.toInstant().toEpochMilli())
        put(Events.EVENT_TIMEZONE, if (allDay) "UTC" else start.zone.id)
        put(Events.ALL_DAY, if (allDay) 1 else 0)
    }

    private fun syncAdapterUri(uri: Uri): Uri = uri.buildUpon()
        .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
        .appendQueryParameter(Calendars.ACCOUNT_NAME, ACCOUNT_NAME)
        .appendQueryParameter(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
        .build()

    private fun calendarSelectionArgs() = arrayOf(ACCOUNT_NAME, CalendarContract.ACCOUNT_TYPE_LOCAL, CALENDAR_NAME)

    private companion object {
        const val ACCOUNT_NAME = "com.stellfinder.app.calendar.test"
        const val CALENDAR_NAME = "StellFinder"
        const val TEST_DESCRIPTION = "StellFinder Now Brief calendar test"
        const val CALENDAR_SELECTION = "${Calendars.ACCOUNT_NAME} = ? AND ${Calendars.ACCOUNT_TYPE} = ? AND ${Calendars.NAME} = ? COLLATE NOCASE"
    }
}
