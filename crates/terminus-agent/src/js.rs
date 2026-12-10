//! As regras do JavaScript que os scripts do Electron seguem sem dizer, para
//! a saída sair igual byte a byte: o que é espaço no `trim()` e no `\s`, como
//! um número vira texto, o `String(x)`, o que é "verdadeiro", o
//! `JSON.stringify` (a ordem das chaves do V8) e o `JSON.parse`.

use serde_json::{Map, Number, Value};

/// O `\s` e o `trim()` do JavaScript: os espaços (Zs, o tab, o VT, o FF, o
/// U+FEFF) e as quebras de linha (LF, CR, U+2028, U+2029). O U+0085 não entra
/// (o `str::trim` do Rust o tiraria; o do JavaScript, não).
pub fn is_space(c: char) -> bool {
    matches!(
        c,
        '\u{9}' | '\u{A}' | '\u{B}' | '\u{C}' | '\u{D}' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}'
    )
}

pub fn trim(s: &str) -> &str {
    s.trim_matches(is_space)
}

pub fn trim_start(s: &str) -> &str {
    s.trim_start_matches(is_space)
}

pub fn trim_end(s: &str) -> &str {
    s.trim_end_matches(is_space)
}

/// O campo de um objeto (`o.k`, `o?.k`); de qualquer outra coisa, nada.
pub fn get<'a>(v: Option<&'a Value>, k: &str) -> Option<&'a Value> {
    v?.as_object()?.get(k)
}

/// O `x ?? y` sobre um campo: nada e `null` contam como ausentes.
pub fn present(v: Option<&Value>) -> Option<&Value> {
    v.filter(|v| !v.is_null())
}

/// `!!x`.
pub fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(_) | Value::Object(_)) => true,
    }
}

/// `a === b` entre dois valores que vieram de JSON (objetos e listas nunca são o mesmo).
pub fn strict_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Null, Value::Null) => true,
        (Value::Bool(x), Value::Bool(y)) => x == y,
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::String(x), Value::String(y)) => x == y,
        _ => false,
    }
}

/// Um número como o JavaScript o escreve (`Number.prototype.toString`): os
/// inteiros até 2^53 como vieram, o resto pelo double mais próximo.
pub fn number(n: &Number) -> String {
    const SAFE: u64 = 1 << 53;
    if let Some(u) = n.as_u64().filter(|u| *u <= SAFE) {
        return u.to_string();
    }
    if let Some(i) = n.as_i64().filter(|i| i.unsigned_abs() <= SAFE) {
        return i.to_string();
    }
    float(n.as_f64().unwrap_or(f64::NAN))
}

/// O `Number::toString` do ECMAScript: os dígitos mais curtos que voltam ao
/// mesmo double, sem expoente entre 1e-7 e 1e21.
pub fn float(x: f64) -> String {
    if x == 0.0 {
        return "0".into();
    }
    if x.is_nan() {
        return "NaN".into();
    }
    if x.is_infinite() {
        return if x > 0.0 { "Infinity".into() } else { "-Infinity".into() };
    }
    let sign = if x < 0.0 { "-" } else { "" };
    // o `{:e}` do Rust dá os dígitos mais curtos: "1.2345e-7", "5e0"
    let e = format!("{:e}", x.abs());
    let (mantissa, exp) = e.split_once('e').unwrap_or((e.as_str(), "0"));
    let exp: i32 = exp.parse().unwrap_or(0);
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let k = digits.len() as i32;
    let n = exp + 1;
    let body = if k <= n && n <= 21 {
        format!("{digits}{}", "0".repeat((n - k) as usize))
    } else if 0 < n && n <= 21 {
        format!("{}.{}", &digits[..n as usize], &digits[n as usize..])
    } else if -6 < n && n <= 0 {
        format!("0.{}{digits}", "0".repeat((-n) as usize))
    } else {
        let e = n - 1;
        let m = if k == 1 { digits.clone() } else { format!("{}.{}", &digits[..1], &digits[1..]) };
        format!("{m}e{}{}", if e >= 0 { "+" } else { "-" }, e.abs())
    };
    format!("{sign}{body}")
}

/// `String(x)` (e o `${x}` de um valor que existe).
pub fn string(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => number(n),
        Value::String(s) => s.clone(),
        // Array.prototype.join(","): null e undefined viram ""
        Value::Array(a) => a.iter().map(|e| if e.is_null() { String::new() } else { string(e) }).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

/// `${x}` num template: o que falta vira "undefined".
pub fn template(v: Option<&Value>) -> String {
    v.map_or_else(|| "undefined".into(), string)
}

/// `s.slice(0, n)`: as primeiras n unidades UTF-16 (meio par vira U+FFFD, como na gravação do Node).
pub fn slice16(s: &str, n: usize) -> String {
    let units: Vec<u16> = s.encode_utf16().take(n).collect();
    String::from_utf16_lossy(&units)
}

/// `JSON.stringify(v)`, com a ordem das chaves do V8: as que são índice
/// (0, 1, 42…) primeiro, em ordem; as outras na ordem em que entraram.
pub fn stringify(v: &Value) -> String {
    let mut out = String::new();
    write(v, &mut out);
    out
}

fn write(v: &Value, out: &mut String) {
    match v {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => {
            let x = n.as_f64().unwrap_or(0.0);
            out.push_str(&if x.is_finite() { number(n) } else { "null".into() })
        }
        Value::String(s) => quote(s, out),
        Value::Array(a) => {
            out.push('[');
            for (i, e) in a.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write(e, out);
            }
            out.push(']');
        }
        Value::Object(m) => {
            out.push('{');
            for (i, (k, e)) in ordered(m).into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                quote(k, out);
                out.push(':');
                write(e, out);
            }
            out.push('}');
        }
    }
}

/// O escape do `JSON.stringify` é o do serde_json: `"`, `\`, \b \f \n \r \t e \u00xx em minúsculas.
fn quote(s: &str, out: &mut String) {
    out.push_str(&serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into()));
}

pub fn index_key(k: &str) -> Option<u32> {
    let b = k.as_bytes();
    if b.is_empty() || b.len() > 10 || !b.iter().all(u8::is_ascii_digit) || (b.len() > 1 && b[0] == b'0') {
        return None;
    }
    k.parse::<u64>().ok().filter(|n| *n <= 4_294_967_294).map(|n| n as u32)
}

pub fn ordered(m: &Map<String, Value>) -> Vec<(&String, &Value)> {
    let mut idx: Vec<(u32, &String, &Value)> = m.iter().filter_map(|(k, v)| index_key(k).map(|n| (n, k, v))).collect();
    idx.sort_by_key(|(n, ..)| *n);
    idx.into_iter().map(|(_, k, v)| (k, v)).chain(m.iter().filter(|(k, _)| index_key(k).is_none())).collect()
}

/// `JSON.parse(s)`, ou nada se der erro. O serde_json recusa um `\uD800`
/// sozinho, que o JavaScript aceita; aí ele vira U+FFFD (o que o Node
/// escreveria em UTF-8 de qualquer jeito) e se lê de novo.
pub fn parse(s: &str) -> Option<Value> {
    match serde_json::from_str(s) {
        Ok(v) => Some(v),
        Err(_) if s.contains("\\u") => serde_json::from_str(&lone_surrogates(s)).ok(),
        Err(_) => None,
    }
}

fn hex4(b: &[u8]) -> Option<u32> {
    let t = std::str::from_utf8(b.get(..4)?).ok()?;
    if t.bytes().all(|c| c.is_ascii_hexdigit()) { u32::from_str_radix(t, 16).ok() } else { None }
}

/// Troca, dentro das strings, cada `\uD800`–`\uDFFF` sem par por `�`.
fn lone_surrogates(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    let mut in_string = false;
    while i < b.len() {
        let c = b[i];
        if !in_string {
            in_string = c == b'"';
            out.push(c);
            i += 1;
            continue;
        }
        match c {
            b'"' => {
                in_string = false;
                out.push(c);
                i += 1;
            }
            b'\\' if b.get(i + 1) == Some(&b'u') => match hex4(&b[i + 2..]) {
                Some(0xD800..=0xDBFF) => {
                    let low = (b.get(i + 6) == Some(&b'\\') && b.get(i + 7) == Some(&b'u')).then(|| hex4(&b[i + 8..])).flatten();
                    if matches!(low, Some(0xDC00..=0xDFFF)) {
                        out.extend_from_slice(&b[i..i + 12]);
                        i += 12;
                    } else {
                        out.extend_from_slice(b"\\uFFFD");
                        i += 6;
                    }
                }
                Some(0xDC00..=0xDFFF) => {
                    out.extend_from_slice(b"\\uFFFD");
                    i += 6;
                }
                _ => {
                    out.extend_from_slice(&b[i..(i + 2).min(b.len())]);
                    i += 2;
                }
            },
            b'\\' => {
                out.extend_from_slice(&b[i..(i + 2).min(b.len())]);
                i += 2;
            }
            _ => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8(out).unwrap_or_default()
}

// ---- o que as statuslines (S6b) usam a mais ----

/// O `a || b || …` sobre campos: o primeiro "verdadeiro"; nada quando nenhum é (quem chama põe o padrão).
pub fn or<'a>(vals: &[Option<&'a Value>]) -> Option<&'a Value> {
    vals.iter().copied().find(|v| truthy(*v)).flatten()
}

/// O campo só se for "verdadeiro" (o `(m && m.id) || ''`, com o `''` como nada).
pub fn truthy_field<'a>(v: Option<&'a Value>) -> Option<&'a Value> {
    v.filter(|x| truthy(Some(*x)))
}

/// `o[k]` num objeto ou numa lista (na lista, `k` é o índice).
pub fn index<'a>(v: Option<&'a Value>, k: &str) -> Option<&'a Value> {
    match v? {
        Value::Object(m) => m.get(k),
        Value::Array(a) => index_key(k).and_then(|i| a.get(i as usize)),
        _ => None,
    }
}

/// Os nomes que todo objeto do JavaScript herda: `palette[k]` com um deles acha uma função (sem `label`, sem `color`).
pub fn inherited(k: &str) -> bool {
    matches!(
        k,
        "constructor" | "__defineGetter__" | "__defineSetter__" | "hasOwnProperty" | "__lookupGetter__" | "__lookupSetter__" | "isPrototypeOf" | "propertyIsEnumerable" | "toString" | "valueOf" | "__proto__" | "toLocaleString"
    )
}

/// `Number(s)` de um texto: os espaços do `trim()` em volta, vazio é 0, `0x`/`0o`/`0b`, `Infinity`; o resto é NaN.
pub fn str_to_number(s: &str) -> f64 {
    let t = trim(s);
    if t.is_empty() {
        return 0.0;
    }
    let b = t.as_bytes();
    if b.len() > 2 && b[0] == b'0' {
        let radix = match b[1] {
            b'x' | b'X' => 16,
            b'o' | b'O' => 8,
            b'b' | b'B' => 2,
            _ => 0,
        };
        if radix != 0 {
            let mut v = 0f64;
            for c in t[2..].chars() {
                let Some(d) = c.to_digit(radix) else { return f64::NAN };
                v = v * f64::from(radix) + f64::from(d);
            }
            return v;
        }
    }
    let (neg, rest) = match t.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, t.strip_prefix('+').unwrap_or(t)),
    };
    let v = if rest == "Infinity" {
        f64::INFINITY
    } else if decimal_literal(rest) {
        rest.parse::<f64>().unwrap_or(f64::NAN)
    } else {
        return f64::NAN;
    };
    if neg { -v } else { v }
}

/// `123`, `1.5`, `.5`, `5.`, `1e-3` (sem sinal: quem chama já tirou).
fn decimal_literal(s: &str) -> bool {
    let b = s.as_bytes();
    let digits = |from: usize| b[from.min(b.len())..].iter().take_while(|c| c.is_ascii_digit()).count();
    let int = digits(0);
    let mut i = int;
    let mut frac = 0;
    if b.get(i) == Some(&b'.') {
        frac = digits(i + 1);
        i += 1 + frac;
    }
    if int + frac == 0 {
        return false;
    }
    if matches!(b.get(i), Some(b'e' | b'E')) {
        i += 1;
        if matches!(b.get(i), Some(b'+' | b'-')) {
            i += 1;
        }
        let e = digits(i);
        if e == 0 {
            return false;
        }
        i += e;
    }
    i == b.len()
}

/// O `ToNumber` do JavaScript (o que `Math.round(x)`, `x < 50` e `x - y` fazem com um valor que veio de JSON).
pub fn to_number(v: Option<&Value>) -> f64 {
    match v {
        None => f64::NAN,
        Some(Value::Null) => 0.0,
        Some(Value::Bool(b)) => f64::from(u8::from(*b)),
        Some(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Some(Value::String(s)) => str_to_number(s),
        // a lista vira texto (`join(",")`) e o texto vira número
        Some(a @ Value::Array(_)) => str_to_number(&string(a)),
        Some(Value::Object(_)) => f64::NAN,
    }
}

/// Um valor primitivo do JavaScript, para o `+` (que junta textos ou soma números) e o `String(n)`.
#[derive(Clone, Debug, PartialEq)]
pub enum Prim {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
}

impl Prim {
    /// O `ToPrimitive` de um valor de JSON: listas e objetos viram texto.
    pub fn of(v: &Value) -> Prim {
        match v {
            Value::Null => Prim::Null,
            Value::Bool(b) => Prim::Bool(*b),
            Value::Number(n) => Prim::Num(n.as_f64().unwrap_or(f64::NAN)),
            Value::String(s) => Prim::Str(s.clone()),
            other => Prim::Str(string(other)),
        }
    }

    pub fn num(&self) -> f64 {
        match self {
            Prim::Null => 0.0,
            Prim::Bool(b) => f64::from(u8::from(*b)),
            Prim::Num(x) => *x,
            Prim::Str(s) => str_to_number(s),
        }
    }

    pub fn text(&self) -> String {
        match self {
            Prim::Null => "null".into(),
            Prim::Bool(b) => b.to_string(),
            Prim::Num(x) => float(*x),
            Prim::Str(s) => s.clone(),
        }
    }

    /// `a + b`: com um texto dos dois lados ou de um, junta; senão, soma.
    pub fn add(&self, other: &Prim) -> Prim {
        if matches!(self, Prim::Str(_)) || matches!(other, Prim::Str(_)) {
            Prim::Str(self.text() + &other.text())
        } else {
            Prim::Num(self.num() + other.num())
        }
    }
}

/// `Math.round`: o meio vai para cima (-2,5 dá -2).
pub fn round(x: f64) -> f64 {
    if !x.is_finite() {
        return x;
    }
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// `Math.min` (um NaN dá NaN; o `f64::min` do Rust o ignoraria).
pub fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else { a.min(b) }
}

/// `Math.max`.
pub fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else { a.max(b) }
}

/// `x.toFixed(digits)`: pelo valor exato do double, e o meio vai para longe do zero (1.25 dá "1.3"; o `{:.1}` do
/// Rust daria "1.2").
pub fn to_fixed(x: f64, digits: usize) -> String {
    if !x.is_finite() || x.abs() >= 1e21 {
        return float(x);
    }
    // a expansão decimal exata do double (1100 casas cobrem até o menor subnormal)
    let exact = format!("{:.1100}", x.abs());
    let (int, frac) = exact.split_once('.').unwrap_or((exact.as_str(), ""));
    let mut ds: Vec<u8> = int.bytes().chain(frac.bytes().chain(std::iter::repeat(b'0')).take(digits)).collect();
    if frac.as_bytes().get(digits).is_some_and(|d| *d >= b'5') {
        let mut i = ds.len();
        loop {
            if i == 0 {
                ds.insert(0, b'1');
                break;
            }
            i -= 1;
            if ds[i] == b'9' {
                ds[i] = b'0';
            } else {
                ds[i] += 1;
                break;
            }
        }
    }
    let int_len = ds.len() - digits;
    let mut s = String::from_utf8_lossy(&ds[..int_len]).into_owned();
    if digits > 0 {
        s.push('.');
        s.push_str(&String::from_utf8_lossy(&ds[int_len..]));
    }
    if x < 0.0 { format!("-{s}") } else { s }
}

/// `parseInt(s, 10)`.
pub fn parse_int10(s: &str) -> f64 {
    let t = trim_start(s);
    let (neg, rest) = match t.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, t.strip_prefix('+').unwrap_or(t)),
    };
    let n = rest.bytes().take_while(u8::is_ascii_digit).count();
    if n == 0 {
        return f64::NAN;
    }
    let v: f64 = rest[..n].parse().unwrap_or(f64::NAN);
    if neg { -v } else { v }
}

/// `String(x).padStart(2, '0')`.
pub fn pad2(s: &str) -> String {
    if s.encode_utf16().count() < 2 { format!("0{s}") } else { s.to_owned() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_statuslines_arithmetic_is_javascripts() {
        for (s, want) in [("", 0.0), ("  42 ", 42.0), ("0x1A", 26.0), ("1e3", 1000.0), ("-.5", -0.5), ("5.", 5.0), ("+Infinity", f64::INFINITY), ("\u{FEFF}7\n", 7.0)] {
            assert_eq!(str_to_number(s), want, "{s:?}");
        }
        for s in ["12abc", "inf", "nan", "1e", ".", "-0x10", "1_0", "--1"] {
            assert!(str_to_number(s).is_nan(), "{s:?}");
        }
        assert_eq!(to_number(Some(&json!([5]))), 5.0);
        assert_eq!(to_number(Some(&json!([]))), 0.0);
        assert!(to_number(Some(&json!([1, 2]))).is_nan() && to_number(Some(&json!({}))).is_nan() && to_number(None).is_nan());
        assert_eq!(to_number(Some(&json!(true))), 1.0);
        assert_eq!(Prim::Str("5".into()).add(&Prim::Num(3.0)), Prim::Str("53".into()));
        assert_eq!(Prim::Bool(true).add(&Prim::Num(1.0)), Prim::Num(2.0));
        assert_eq!(Prim::of(&json!({"a": 1})).add(&Prim::Num(0.0)), Prim::Str("[object Object]0".into()));
        assert_eq!(Prim::Null.add(&Prim::Str("a".into())), Prim::Str("nulla".into()));
        for (x, want) in [(2.5, 3.0), (-2.5, -2.0), (0.49999999999999994, 0.0), (-0.4, 0.0), (41.5, 42.0)] {
            assert_eq!(round(x), want, "{x}");
        }
        assert!(min(1.0, f64::NAN).is_nan() && max(f64::NAN, 0.0).is_nan());
        for (x, want) in [(1.25, "1.3"), (1.35, "1.4"), (0.05, "0.1"), (1.0, "1.0"), (9.96, "10.0"), (200.0, "200.0"), (-0.01, "-0.0"), (2.45, "2.5"), (2.449999, "2.4"), (1e21, "1e+21")] {
            assert_eq!(to_fixed(x, 1), want, "{x}");
        }
        assert_eq!(to_fixed(f64::INFINITY, 1), "Infinity");
        assert_eq!(parse_int10(" 80abc"), 80.0);
        assert!(parse_int10("").is_nan() && parse_int10("x1").is_nan());
        assert_eq!(parse_int10("-5"), -5.0);
        assert_eq!((pad2("7"), pad2("12"), pad2("NaN")), ("07".to_string(), "12".to_string(), "NaN".to_string()));
        assert_eq!(or(&[None, Some(&json!("")), Some(&json!(0)), Some(&json!("x"))]), Some(&json!("x")));
        assert_eq!(index(Some(&json!([7, 8])), "1"), Some(&json!(8)));
        assert!(inherited("constructor") && inherited("__proto__") && !inherited("high"));
    }

    #[test]
    fn numbers_as_javascript_writes_them() {
        for (x, want) in [
            (0.1, "0.1"),
            (123.456, "123.456"),
            (1e21, "1e+21"),
            (1e20, "100000000000000000000"),
            (1e-7, "1e-7"),
            (1.5e-7, "1.5e-7"),
            (0.000001, "0.000001"),
            (-2.5, "-2.5"),
            (-0.0, "0"),
            (5e-324, "5e-324"),
            (1.7976931348623157e308, "1.7976931348623157e+308"),
            (9007199254740994.0, "9007199254740994"),
        ] {
            assert_eq!(float(x), want, "{x}");
        }
        let n = |s: &str| number(&serde_json::from_str::<Number>(s).unwrap());
        assert_eq!(n("1.0"), "1");
        assert_eq!(n("-0"), "0");
        assert_eq!(n("42"), "42");
        assert_eq!(n("18446744073709551615"), "18446744073709552000");
        assert_eq!(n("-9007199254740993"), "-9007199254740992");
    }

    #[test]
    fn trim_is_javascripts() {
        assert_eq!(trim("\u{FEFF}\u{A0}\u{2028} a \u{3000}\t"), "a");
        // o U+0085 não é espaço no JavaScript
        assert_eq!(trim("\u{85}a\u{85}"), "\u{85}a\u{85}");
        assert_eq!(trim_end("a \r"), "a");
        assert_eq!(trim_start("\n\u{200A}b "), "b ");
    }

    #[test]
    fn string_truthy_and_equality() {
        assert_eq!(string(&json!([1, null, "a", [2, 3], {"x": 1}])), "1,,a,2,3,[object Object]");
        assert_eq!(string(&json!(true)), "true");
        assert_eq!(template(None), "undefined");
        assert_eq!(template(Some(&Value::Null)), "null");
        assert!(!truthy(Some(&json!(0))) && !truthy(Some(&json!(""))) && !truthy(None));
        assert!(truthy(Some(&json!([]))) && truthy(Some(&json!({}))) && truthy(Some(&json!("0"))));
        assert!(strict_eq(&json!(1), &json!(1.0)) && !strict_eq(&json!({}), &json!({})) && !strict_eq(&json!("1"), &json!(1)));
        assert_eq!(slice16("😀😀😀😀😀", 3), "😀\u{FFFD}");
    }

    #[test]
    fn stringify_keeps_v8s_key_order() {
        let v = parse(r#"{"b":1,"10":2,"a":[1.0,"é\n\u0001"],"2":null,"01":3}"#).unwrap();
        assert_eq!(stringify(&v), r#"{"2":null,"10":2,"b":1,"a":[1,"é\n\u0001"],"01":3}"#);
    }

    #[test]
    fn parse_takes_a_lone_surrogate_like_javascript() {
        assert_eq!(parse(r#"{"t":"a\ud800b"}"#), Some(json!({"t": "a\u{FFFD}b"})));
        assert_eq!(parse(r#"{"t":"\udc00 😀 \\ud800"}"#), Some(json!({"t": "\u{FFFD} 😀 \\ud800"})));
        assert_eq!(parse("{\"t\": 1"), None);
        assert_eq!(parse(" [1] \r\n"), Some(json!([1])));
    }
}
