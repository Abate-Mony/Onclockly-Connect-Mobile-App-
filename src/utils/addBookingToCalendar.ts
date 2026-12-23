import { requireOptionalNativeModule } from "expo"
import { Platform } from "react-native"
import { bookingDayKey, dateFromDayKey } from "./bookingCalendar"
import type { PortalBooking } from "./types"

export type AddToCalendarResult = "saved" | "dismissed" | "permission-denied"

/**
 * False on app builds made before expo-calendar was added. expo-calendar throws as soon as it is
 * imported when its native module is missing, so it is only loaded after this check passes.
 */
export const calendarAvailable = Platform.OS !== "web" && requireOptionalNativeModule("ExpoCalendar") != null

function atTime(day: Date, time: string): Date | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(time ?? "")
  if (!match) return null
  const d = new Date(day)
  d.setHours(Number(match[1]), Number(match[2]), 0, 0)
  return d
}

/** Works out the booking's start and end as local dates, or null if the booking has no usable date/time. */
export function bookingEventTimes(booking: Pick<PortalBooking, "date" | "startTime" | "endTime">) {
  const key = bookingDayKey(booking.date)
  if (!key) return null
  const day = dateFromDayKey(key)
  const start = atTime(day, booking.startTime)
  if (!start) return null
  let end = atTime(day, booking.endTime) ?? new Date(start.getTime() + 60 * 60 * 1000)
  // A booking that ends at or before its start time runs past midnight.
  if (end <= start) end = new Date(end.getTime() + 24 * 60 * 60 * 1000)
  return { start, end }
}

/**
 * Opens the phone's own "new event" sheet, filled in with the booking.
 * The user confirms it there, so no calendar permission is needed on iOS 17+ or Android.
 */
export async function addBookingToCalendar(booking: PortalBooking): Promise<AddToCalendarResult> {
  const times = bookingEventTimes(booking)
  if (!times) throw new Error("This booking has no valid date or time")
  if (!calendarAvailable) throw new Error("Calendar isn't available in this app build")
  const Calendar = await import("expo-calendar/legacy")

  // Before iOS 17 the system sheet still requires calendar access.
  if (Platform.OS === "ios" && Number.parseInt(String(Platform.Version), 10) < 17) {
    const { granted } = await Calendar.requestCalendarPermissionsAsync()
    if (!granted) return "permission-denied"
  }

  const location = [booking.location, booking.address].filter(Boolean).join(", ")
  const notes = [
    booking.description,
    booking.siteSnapshot?.accessInstructions && `Access: ${booking.siteSnapshot.accessInstructions}`,
    booking.siteSnapshot?.parkingInstructions && `Parking: ${booking.siteSnapshot.parkingInstructions}`,
  ].filter(Boolean).join("\n\n")

  const result = await Calendar.createEventInCalendarAsync({
    title: booking.title,
    startDate: times.start,
    endDate: times.end,
    location: location || undefined,
    notes: notes || undefined,
  })

  // Only iOS reports a confirmed save. Android always returns "done", so it can't tell us.
  return result.action === Calendar.CalendarDialogResultActions.saved ? "saved" : "dismissed"
}
