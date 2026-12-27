//! How a date and a time are written where somebody is. The app's words are English everywhere, but "3:45 PM" and "Nov 3" are hard to read
//! for most people who don't live where they are written like that, so the order and the clock follow the region in the system's settings.

use std::sync::atomic::{AtomicU8, Ordering::Relaxed};

use crate::date::Style;

const AMERICAN: u8 = 0;
const TWELVE: u8 = 1;
const TWENTY_FOUR: u8 = 2;

static WRITTEN: AtomicU8 = AtomicU8::new(AMERICAN);

/// Where English puts the month before the day, always with a twelve-hour clock.
const MONTH_FIRST: &[&str] = &["AS", "CA", "GU", "MH", "MP", "PH", "PR", "PW", "UM", "US", "VI"];
/// Where the day comes first and the clock has twelve hours (CLDR's `timeData`).
const TWELVE_HOURS: &[&str] = &[
    "AE", "AG", "AL", "AU", "BB", "BD", "BH", "BM", "BN", "BO", "BS", "BT", "CO", "CR", "CU", "CY", "DJ", "DM", "DO", "DZ", "EC", "EG", "EH", "ER",
    "ET", "FJ", "FM", "GD", "GH", "GM", "GR", "GT", "GY", "HK", "HN", "IN", "IQ", "JM", "JO", "KH", "KI", "KN", "KP", "KR", "KW", "KY", "LB", "LC",
    "LR", "LS", "LY", "MO", "MR", "MW", "MX", "MY", "NA", "NI", "NZ", "OM", "PA", "PE", "PG", "PK", "PS", "QA", "SA", "SB", "SD", "SG", "SL", "SO",
    "SS", "SV", "SY", "SZ", "TC", "TD", "TN", "TO", "TT", "TW", "VC", "VE", "VG", "VU", "WS", "YE",
];

/// Writes dates from now on as they are written in the region of the first of `languages` that names one (`tr-TR`, `en_GB`).
pub fn follow(languages: &[String]) {
    WRITTEN.store(written(languages), Relaxed);
}

fn written(languages: &[String]) -> u8 {
    let region = languages.iter().find_map(|tag| {
        let region = tag.split(['-', '_']).skip(1).find(|part| part.len() == 2 && part.bytes().all(|b| b.is_ascii_alphabetic()))?;
        Some(region.to_ascii_uppercase())
    });
    match region.as_deref() {
        Some(region) if MONTH_FIRST.contains(&region) => AMERICAN,
        Some(region) if TWELVE_HOURS.contains(&region) => TWELVE,
        Some(_) => TWENTY_FOUR,
        None if languages.first().is_none_or(|tag| tag.starts_with("en")) => AMERICAN,
        None => TWENTY_FOUR,
    }
}

/// How `style` is written there, or `None` where it is as the catalog has it.
pub(crate) fn pattern(style: Style) -> Option<&'static str> {
    Some(match (WRITTEN.load(Relaxed), style) {
        (AMERICAN, _) | (TWELVE, Style::Time) => return None,
        (_, Style::MonthDay) => "{{d}} {{month}}",
        (_, Style::MonthDayYear) => "{{d}} {{month}} {{y}}",
        (TWELVE, Style::DateTime | Style::MonthDayYearTime) => "{{d}} {{month}} {{y}}, {{h}}:{{mm}} {{dayPeriod}}",
        (TWELVE, Style::MonthDayTime) => "{{d}} {{month}}, {{h}}:{{mm}} {{dayPeriod}}",
        (TWELVE, Style::MonthDayTimeZone) => "{{d}} {{month}}, {{h}}:{{mm}} {{dayPeriod}} {{zone}}",
        (_, Style::Time) => "{{HH}}:{{mm}}",
        (_, Style::DateTime | Style::MonthDayYearTime) => "{{d}} {{month}} {{y}}, {{HH}}:{{mm}}",
        (_, Style::MonthDayTime) => "{{d}} {{month}}, {{HH}}:{{mm}}",
        (_, Style::MonthDayTimeZone) => "{{d}} {{month}}, {{HH}}:{{mm}} {{zone}}",
    })
}

#[cfg(test)]
mod tests {
    use super::{AMERICAN, TWELVE, TWENTY_FOUR, written};

    #[test]
    fn the_first_region_named_decides() {
        for (tags, expected) in [
            (&["en-US"][..], AMERICAN), (&["tr-TR", "en-US"], TWENTY_FOUR), (&["en-TR"], TWENTY_FOUR), (&["en-GB"], TWENTY_FOUR), (&["en-AU"], TWELVE),
            (&["en"], AMERICAN), (&[], AMERICAN), (&["de"], TWENTY_FOUR), (&["zh-Hant-TW"], TWELVE), (&["en", "tr-TR"], TWENTY_FOUR),
        ] {
            let tags: Vec<String> = tags.iter().map(|&tag| tag.to_owned()).collect();
            assert_eq!(written(&tags), expected, "{tags:?}");
        }
    }
}
