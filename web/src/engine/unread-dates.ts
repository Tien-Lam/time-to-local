import { dayIndex, dayName, monthStart } from "./calendar-words";
import { DAY_OF_MONTH_ENDS, month } from "./wording-patterns";
import { temporal as Temporal } from "./temporal";

/** Words that give a date which the times beside them must not ignore. */
export interface UnreadDate {
  index: number;
  end: number;
  warning: string;
  /** Said only when a time depends on it: "Freitag" may be somebody's name. */
  quiet?: boolean;
}

/** Month names of other languages, by month, in the form used beside a day. */
const FOREIGN_MONTHS = [
  "januar|jänner|janvier|enero|gennaio|janeiro|januari|stycznia|января",
  "februar|février|fevrier|febrero|febbraio|fevereiro|februari|lutego|февраля",
  "märz|maerz|mars|marzo|março|maart|marca|марта",
  "avril|abril|aprile|kwietnia|апреля",
  "mai|mayo|maggio|maio|mei|maj|maja|мая",
  "juni|juin|junio|giugno|junho|czerwca|июня",
  "juli|juillet|julio|luglio|julho|lipca|июля",
  "août|aout|agosto|augusti|augustus|sierpnia|августа",
  "septembre|septiembre|settembre|setembro|września|wrzesnia|сентября",
  "oktober|octobre|octubre|ottobre|outubro|października|pazdziernika|октября",
  "novembre|noviembre|novembro|listopada|ноября",
  "dezember|décembre|decembre|diciembre|dicembre|dezembro|grudnia|декабря",
].map((names) => names.split("|"));
const monthOf = new Map(
  FOREIGN_MONTHS.flatMap((names, i) => names.map((name) => [name, i + 1])),
);
const foreign = [...monthOf.keys()].sort((a, b) => b.length - a.length);
const ENGLISH_MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );
/** German writes its months with a capital, and most other languages do not. */
const CAPITAL_MONTHS =
  /^(?:Januar|Jänner|Februar|März|Mai|Juni|Juli|Oktober|Dezember)$/;

/** "15 mai 2026", "15. März", "15 de mayo de 2026": the day, month and year. In
 * "3 mars bars" the month is another word. */
export const FOREIGN_DATE = new RegExp(
  `(?<![\\p{L}\\d/.:-])(?<day>\\d{1,2})(?:er|[.º°])?[ \\t]+(?:de[ \\t]+)?(?<month>${foreign.join("|")})(?![\\p{L}\\d-])\\.?(?:[ \\t]+(?:del?[ \\t]+)?(?<year>20\\d\\d)(?!\\d)|(?=[ \\t]*(?:$|[\\n,.;:!?)]|\\d|(?:à|a[ \\t]las?|alle|às|om|um|kl|в)(?!\\p{L}))))`,
  "giu",
);
export function inEnglish(match: RegExpMatchArray): string | undefined {
  const { day, month: name, year } = match.groups!;
  if (/^\p{Lu}/u.test(name) && !year && !CAPITAL_MONTHS.test(name)) return;
  const english = ENGLISH_MONTHS[monthOf.get(name.toLowerCase())! - 1];
  return `${day} ${english}${year ? ` ${year}` : ""}`;
}

/** Days named in other languages. They are too often names to translate. */
const FOREIGN_DAY_NAME =
  /(?:(?:[Mm]on|[Dd]iens|[Dd]onners|[Ff]rei|[Ss]ams|[Ss]onn)tag|[Mm]ittwoch|[Ss]onnabend|[Üü]bermorgen|morgen|Morgen(?=[ \t]+um)|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|[Dd]emain|lunes|martes|mi[ée]rcoles|jueves|viernes|s[áa]bado|domingo|[Mm]añana|luned[ìi]|marted[ìi]|mercoled[ìi]|gioved[ìi]|venerd[ìi]|sabato|domenica|[Dd]omani|(?:segunda|terça|quarta|quinta|sexta)-feira|[Aa]manhã|(?:maan|dins|woens|donder|vrij|zater|zon)dag|(?:mån|tis|ons|tors|fre|lör|sön)dag|понедельник|вторник|сред[ау]|четверг|пятниц[ау]|суббот[ау]|воскресенье|завтра)|明日|明後日|明天|后天|내일|[月火水木金土日]曜日/;
const FOREIGN_DAY = new RegExp(
  `(?<!\\p{L})(?:${FOREIGN_DAY_NAME.source})(?!\\p{L})(?! gras\\b)`,
  "gu",
);
const ENGLISH =
  /\b(?:and|at|by|for|from|is|meet|meeting|opens|our|presents|speaks|starts|the|to|with|your)\b/i;
/** "Dr. Freitag", "with Lisa Sonntag" and "Café Demain" in an English line. */
function isName(text: string, { index, 0: word }: RegExpMatchArray): boolean {
  const from = text.lastIndexOf("\n", index! - 1) + 1;
  const before = text.slice(Math.max(from, index! - 30), index);
  if (/\b(?:dr|mrs?|ms|prof|herr|frau|ask|with)[. \t]+$/i.test(before))
    return true;
  const line = text.slice(from).match(/^[^\n]{0,300}/)![0];
  if (!ENGLISH.test(line)) return false;
  return (
    /\p{Lu}\p{Ll}+[ \t]$/u.test(before) ||
    // "The sabado party is at 3pm", unlike "sabado: 3pm" and "3pm on sabado".
    (/\p{L}[ \t]$/u.test(before) &&
      !/(?:\bon|\bam|[A-Z]{2,5}|\d[ap]m)[ \t]$/.test(before) &&
      !/^[ \t]*[,:]?[ \t]*\d/.test(text.slice(index! + word.length)))
  );
}

const NUMERIC_DATE =
  /(?<![\d/.:-])(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})([/.-])(\d{1,2})\5(\d{4}))(?![\d/-])/g;
const NAMED_DATE = new RegExp(
  `(?<![\\d/.:-])(?:(?<before>\\d{1,2})(?:st|nd|rd|th)?[ \\t](?:of[ \\t])?(?<first>${month})\\.?|(?<second>${month})\\.?[ \\t](?<after>\\d{1,2})(?:st|nd|rd|th)?)(?!\\d|[:/]\\d|[ \\t]?[ap]\\.?m\\b)(?:,?[ \\t](?<year>\\d{4})(?!\\d|:\\d))?`,
  "gi",
);
const AFTER_MONTH = new RegExp(`\\b${month}[ \\t]$`, "i");
const isDate = (year: number, monthNumber: number, day: number) =>
  monthNumber >= 1 &&
  monthNumber <= 12 &&
  day >= 1 &&
  day <= Temporal.PlainYearMonth.from({ year, month: monthNumber }).daysInMonth;

/** Dates that no calendar has, and days named in another language. */
export function unreadDates(text: string): UnreadDate[] {
  const found: UnreadDate[] = [];
  const add = (match: RegExpMatchArray, warning: string, quiet?: boolean) =>
    found.push({
      index: match.index!,
      end: match.index! + match[0].length,
      warning,
      ...(quiet ? { quiet } : {}),
    });
  const missing = (match: RegExpMatchArray) =>
    add(
      match,
      `“${match[0]}” isn't a date in the calendar. Correct it in your message.`,
    );
  for (const match of text.matchAll(NUMERIC_DATE)) {
    const [, isoYear, isoMonth, isoDay, one, , two, year] = match;
    if (
      isoYear
        ? !isDate(+isoYear, +isoMonth, +isoDay)
        : !isDate(+year, +one, +two) && !isDate(+year, +two, +one)
    )
      missing(match);
  }
  for (const match of text.matchAll(NAMED_DATE)) {
    const { before, first, second, after, year } = match.groups!;
    const day = +(before ?? after);
    // "May 31 June 2" gives 31 to May, and "Mar 45" may be no date at all.
    if (
      day < 29 ||
      day > 31 ||
      (before &&
        AFTER_MONTH.test(
          text.slice(Math.max(0, match.index! - 12), match.index),
        ))
    )
      continue;
    const name = (first ?? second).slice(0, 3).toLowerCase();
    // Without a year, 29 February is the next one there is.
    if (!isDate(+(year ?? 2028), monthStart.split("|").indexOf(name) + 1, day))
      missing(match);
  }
  for (const match of text.matchAll(FOREIGN_DAY))
    if (!isName(text, match))
      add(
        match,
        `Couldn't read the day “${match[0]}”. Write the date in English, such as 15 May 2026.`,
        true,
      );
  return found.sort((a, b) => a.index - b.index);
}
const NUMBERED_DAY = new RegExp(
  `\\b${dayName},?[ \\t]+(?:the[ \\t]+)?(\\d{1,2})(?:st|nd|rd|th)\\b(?![ \\t]+(?:of|${month}))(?=${DAY_OF_MONTH_ENDS})`,
  "gi",
);
/** "Friday the 11th" where no month nearby has one. */
export const unmatchedDays = (
  text: string,
  read: (index: number, weekday: number) => boolean,
): UnreadDate[] =>
  [...text.matchAll(NUMBERED_DAY)]
    .filter(
      (match) => !read(match.index! + match[0].length - 3, dayIndex(match[1])),
    )
    .map((match) => ({
      index: match.index!,
      end: match.index! + match[0].length,
      warning: `No month close by has a “${match[0]}”. Correct the day in your message, or write the whole date.`,
    }));
