//! O relógio dos scripts do Electron: o `Date.now()`, a hora local do `new Date()` (`getHours`, `getMinutes`) e o
//! `Date.parse` no formato ISO (o que o agy manda: `2026-10-02T23:44:46Z`).

use std::time::{SystemTime, UNIX_EPOCH};

/// `Date.now()`. Nas provas de paridade, `TERMINUS_AGENT_TEST_NOW` (ms desde 1970) fixa o relógio — o Node delas tem
/// o mesmo relógio, pelo parity/clock.cjs —, para as horas, os gradientes e os prazos saírem iguais byte a byte.
pub fn now_ms() -> f64 {
    if let Some(n) = std::env::var("TERMINUS_AGENT_TEST_NOW").ok().and_then(|v| v.trim().parse::<i64>().ok()) {
        return n as f64;
    }
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64)
}

/// Os dias desde 1970-01-01 de uma data (o algoritmo de Howard Hinnant; o dia 30 de fevereiro cai em março, como no
/// `MakeDay` do JavaScript).
pub fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let doy = (153 * ((m + 9) % 12) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// A data de um dia contado desde 1970-01-01.
#[cfg_attr(unix, allow(dead_code))]
pub fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// Quanto a hora local está à frente do UTC nesse instante (ms), com o horário de verão daquela data.
pub fn local_offset_ms(t_ms: f64) -> f64 {
    if !t_ms.is_finite() {
        return 0.0;
    }
    sys::offset_ms(t_ms)
}

/// `new Date(t).getHours()` e `getMinutes()`.
pub fn local_hm(t_ms: f64) -> (i64, i64) {
    let local = (t_ms + local_offset_ms(t_ms)).floor() as i64;
    let ms = local.rem_euclid(86_400_000);
    (ms / 3_600_000, ms / 60_000 % 60)
}

/// `Date.parse(s)` no formato de data e hora do ECMAScript: `2026-10-02`, `2026-10`, `2026`, `±YYYYYY-…`, com
/// `THH:mm`, `:ss`, `.sss` (quantas casas vierem) e `Z` ou `±HH:mm`. Só a data é UTC; data e hora sem fuso é a hora
/// local. Fora desse formato, NaN (o Node ainda tentaria o formato antigo, "Oct 2 2026 …", "5": o agy não manda esses).
pub fn date_parse(s: &str) -> f64 {
    Iso { b: s.as_bytes(), i: 0 }.parse().unwrap_or(f64::NAN)
}

struct Iso<'a> {
    b: &'a [u8],
    i: usize,
}

impl Iso<'_> {
    fn digits(&mut self, n: usize) -> Option<i64> {
        let b = self.b;
        let t = b.get(self.i..self.i + n)?;
        if !t.iter().all(u8::is_ascii_digit) {
            return None;
        }
        self.i += n;
        Some(t.iter().fold(0i64, |acc, d| acc * 10 + i64::from(d - b'0')))
    }

    fn eat(&mut self, c: u8) -> bool {
        let ok = self.b.get(self.i) == Some(&c);
        if ok {
            self.i += 1;
        }
        ok
    }

    fn parse(mut self) -> Option<f64> {
        let year = match *self.b.first()? {
            c @ (b'+' | b'-') => {
                let neg = c == b'-';
                self.i = 1;
                let y = self.digits(6)?;
                if neg && y == 0 {
                    return None;
                }
                if neg { -y } else { y }
            }
            _ => self.digits(4)?,
        };
        let (mut month, mut day) = (1, 1);
        if self.eat(b'-') {
            month = self.digits(2)?;
            if self.eat(b'-') {
                day = self.digits(2)?;
            }
        }
        let (mut h, mut mi, mut sec, mut ms) = (0, 0, 0, 0);
        let mut has_time = false;
        let mut offset: Option<i64> = None;
        // o ' ' no lugar do 'T' o Node aceita pelo formato antigo, com o mesmo sentido
        if self.eat(b'T') || (self.i > 4 && self.eat(b' ')) {
            has_time = true;
            h = self.digits(2)?;
            if !self.eat(b':') {
                return None;
            }
            mi = self.digits(2)?;
            if self.eat(b':') {
                sec = self.digits(2)?;
                if self.eat(b'.') {
                    let start = self.i;
                    while self.b.get(self.i).is_some_and(u8::is_ascii_digit) {
                        self.i += 1;
                    }
                    if self.i == start {
                        return None;
                    }
                    // as três primeiras casas são os ms (".5" é 500; a quarta em diante não conta)
                    let b = self.b;
                    ms = b[start..self.i].iter().chain(b"000").take(3).fold(0i64, |acc, d| acc * 10 + i64::from(d - b'0'));
                }
            }
            if self.eat(b'Z') {
                offset = Some(0);
            } else if let Some(c @ (b'+' | b'-')) = self.b.get(self.i).copied() {
                self.i += 1;
                let oh = self.digits(2)?;
                self.eat(b':');
                let om = self.digits(2)?;
                if oh > 23 || om > 59 {
                    return None;
                }
                offset = Some(if c == b'-' { -(oh * 60 + om) } else { oh * 60 + om });
            }
        }
        if self.i != self.b.len() {
            return None;
        }
        if !(1..=12).contains(&month) || !(1..=31).contains(&day) || h > 24 || mi > 59 || sec > 59 || (h == 24 && (mi > 0 || sec > 0 || ms > 0)) {
            return None;
        }
        let t = (days_from_civil(year, month, day) * 86_400_000 + h * 3_600_000 + mi * 60_000 + sec * 1000 + ms) as f64;
        let t = match offset {
            Some(o) => t - (o * 60_000) as f64,
            None if has_time => t - local_offset_ms(t - local_offset_ms(t)),
            None => t,
        };
        (t.abs() <= 8.64e15).then_some(t)
    }
}

#[cfg(unix)]
mod sys {
    use std::os::raw::{c_char, c_int, c_long};

    /// O `struct tm` (glibc, musl e o Mac têm o `tm_gmtoff` e o `tm_zone` no fim).
    #[repr(C)]
    struct Tm {
        sec: c_int,
        min: c_int,
        hour: c_int,
        mday: c_int,
        mon: c_int,
        year: c_int,
        wday: c_int,
        yday: c_int,
        isdst: c_int,
        gmtoff: c_long,
        zone: *const c_char,
    }

    unsafe extern "C" {
        fn tzset();
        fn localtime_r(time: *const c_long, out: *mut Tm) -> *mut Tm;
    }

    pub fn offset_ms(t_ms: f64) -> f64 {
        let secs = (t_ms / 1000.0).floor() as c_long;
        let mut tm = Tm { sec: 0, min: 0, hour: 0, mday: 0, mon: 0, year: 0, wday: 0, yday: 0, isdst: 0, gmtoff: 0, zone: std::ptr::null() };
        // SAFETY: o tzset lê o TZ (o mesmo que o Node lê); o localtime_r escreve só na estrutura, que é nossa.
        let ok = unsafe {
            tzset();
            !localtime_r(&secs, &mut tm).is_null()
        };
        if ok { tm.gmtoff as f64 * 1000.0 } else { 0.0 }
    }
}

#[cfg(windows)]
mod sys {
    use std::ffi::c_void;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct SystemTime {
        year: u16,
        month: u16,
        day_of_week: u16,
        day: u16,
        hour: u16,
        minute: u16,
        second: u16,
        milliseconds: u16,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SystemTimeToTzSpecificLocalTime(zone: *const c_void, universal: *const SystemTime, local: *mut SystemTime) -> i32;
    }

    pub fn offset_ms(t_ms: f64) -> f64 {
        let t = t_ms.floor() as i64;
        let (days, rem) = (t.div_euclid(86_400_000), t.rem_euclid(86_400_000));
        let (y, m, d) = super::civil_from_days(days);
        if !(1601..=30827).contains(&y) {
            return 0.0;
        }
        let utc = SystemTime {
            year: y as u16,
            month: m as u16,
            day_of_week: (days + 4).rem_euclid(7) as u16,
            day: d as u16,
            hour: (rem / 3_600_000) as u16,
            minute: (rem / 60_000 % 60) as u16,
            second: (rem / 1000 % 60) as u16,
            milliseconds: (rem % 1000) as u16,
        };
        let mut local = SystemTime::default();
        // SAFETY: as duas estruturas são nossas, do tamanho que a função espera; a zona nula é a do sistema.
        if unsafe { SystemTimeToTzSpecificLocalTime(std::ptr::null(), &utc, &mut local) } == 0 {
            return 0.0;
        }
        let back = super::days_from_civil(local.year.into(), local.month.into(), local.day.into()) * 86_400_000
            + i64::from(local.hour) * 3_600_000
            + i64::from(local.minute) * 60_000
            + i64::from(local.second) * 1000
            + i64::from(local.milliseconds);
        (back - t) as f64
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_calendar_both_ways() {
        for days in [-719_468, -1, 0, 1, 10_957, 20_432, 2_932_896] {
            let (y, m, d) = civil_from_days(days);
            assert_eq!(days_from_civil(y, m, d), days, "{y}-{m}-{d}");
        }
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(days_from_civil(2026, 2, 30), days_from_civil(2026, 3, 2));
    }

    #[test]
    fn date_parse_reads_what_agy_sends() {
        // os números são os do Date.parse do Node
        assert_eq!(date_parse("2026-10-02T23:44:46Z"), 1_790_984_686_000.0);
        assert_eq!(date_parse("2026-10-02T23:44:46.5Z"), 1_790_984_686_500.0);
        assert_eq!(date_parse("2026-10-02T23:44:46.123456Z"), 1_790_984_686_123.0);
        assert_eq!(date_parse("2026-10-03T01:44:46+02:00"), 1_790_984_686_000.0);
        assert_eq!(date_parse("2026-10-02T20:44:46-0300"), 1_790_984_686_000.0);
        assert_eq!(date_parse("2026-10-02 23:44:46Z"), 1_790_984_686_000.0);
        assert_eq!(date_parse("2026-10-02"), 1_790_899_200_000.0);
        assert_eq!(date_parse("1970"), 0.0);
        assert_eq!(date_parse("+002026-10-02T23:44:46Z"), 1_790_984_686_000.0);
        for bad in ["", "amanhã", "2026-13-01", "2026-10-02T25:00Z", "2026-10-02T23:44:46ZZ", "-000000-01-01"] {
            assert!(date_parse(bad).is_nan(), "{bad}");
        }
        // sem fuso, a hora é a local: a volta dá a mesma hora local
        let t = date_parse("2026-10-02T23:44:46");
        assert!(t.is_finite());
        assert_eq!(local_hm(t), (23, 44));
    }

    #[test]
    fn local_time_is_utc_plus_the_offset() {
        let t = 1_790_984_686_000.0;
        let off = local_offset_ms(t);
        assert!(off.abs() <= 14.0 * 3_600_000.0, "{off}");
        let (h, m) = local_hm(t);
        let utc_min = 23 * 60 + 44;
        let local_min = (utc_min + (off / 60_000.0) as i64).rem_euclid(1440);
        assert_eq!((h, m), (local_min / 60, local_min % 60));
    }
}
