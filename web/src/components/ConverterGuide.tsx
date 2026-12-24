export function ConverterIntro({ picking }: { picking: boolean }) {
  return (
    <p className="converter-intro">
      {picking
        ? "Pick a date and time to see it in another timezone."
        : "Paste a message to see its times in your timezone."}
    </p>
  );
}

export function ConverterGuide() {
  return (
    <section
      className="converter-guide"
      aria-labelledby="converter-guide-title"
    >
      <h2 id="converter-guide-title">How to convert dates and times</h2>
      <p>
        Paste a message with a date, time and timezone, then choose a city or
        timezone under Convert to. Results update as you type. Send, or pasting
        the whole message, shows the message again with its times converted,
        ready to copy. Copy under a sky takes that time alone.
      </p>
      <p>
        Try “April 9, 2026 3pm in Tokyo” and convert to UTC to get 6:00 am on
        April 9. You can also convert time ranges and Unix timestamps.
      </p>
      <p>
        If the message has no timezone, open “No timezone or date?” and set
        Source timezone. Regional timezones account for daylight saving time;
        fixed UTC offsets stay fixed. When an abbreviation such as CST could
        mean two places, choose the one it means, and set Date order if your
        numeric dates put the day first. Copy range includes both endpoints of
        an unambiguous interval. Time format switches results between 12-hour
        and 24-hour clocks without changing what the message means.
      </p>
      <p>
        Without a message, open Pick a time. Drag the sun or moon in either sky,
        type the date and time or use the calendar, then choose the two
        timezones.
      </p>
      <p>
        Time to Local is free. Conversions run on your device and your message
        is not sent to a server. Once offline readiness is confirmed, you can
        reopen the app and convert new messages without an internet connection.
      </p>
    </section>
  );
}
