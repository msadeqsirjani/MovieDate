#[derive(Debug, PartialEq, Eq)]
pub(super) enum ByteRange {
    Full,
    Partial(u64, u64),
    Unsatisfiable,
}

pub(super) fn parse_range(value: Option<&str>, len: u64) -> ByteRange {
    let Some(value) = value else {
        return ByteRange::Full;
    };
    let Some(range) = value.strip_prefix("bytes=") else {
        return ByteRange::Full;
    };
    // Multipart ranges are optional; return the whole file for these requests.
    if range.contains(',') {
        return ByteRange::Full;
    }
    let Some((start, end)) = range.split_once('-') else {
        return ByteRange::Full;
    };
    if len == 0 {
        return ByteRange::Unsatisfiable;
    }
    if start.is_empty() {
        return match end.parse::<u64>() {
            Ok(0) => ByteRange::Unsatisfiable,
            Ok(suffix) => ByteRange::Partial(len.saturating_sub(suffix), len - 1),
            Err(_) => ByteRange::Full,
        };
    }
    let Ok(start) = start.parse::<u64>() else {
        return ByteRange::Full;
    };
    if start >= len {
        return ByteRange::Unsatisfiable;
    }
    let end = if end.is_empty() {
        len - 1
    } else {
        let Ok(end) = end.parse::<u64>() else {
            return ByteRange::Full;
        };
        end.min(len - 1)
    };
    if end < start {
        return ByteRange::Unsatisfiable;
    }
    ByteRange::Partial(start, end)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ranges() {
        assert_eq!(parse_range(None, 100), ByteRange::Full);
        assert_eq!(
            parse_range(Some("bytes=0-0"), 100),
            ByteRange::Partial(0, 0)
        );
        assert_eq!(
            parse_range(Some("bytes=50-"), 100),
            ByteRange::Partial(50, 99)
        );
        assert_eq!(
            parse_range(Some("bytes=-20"), 100),
            ByteRange::Partial(80, 99)
        );
        assert_eq!(
            parse_range(Some("bytes=-200"), 100),
            ByteRange::Partial(0, 99)
        );
        assert_eq!(
            parse_range(Some("bytes=100-"), 100),
            ByteRange::Unsatisfiable
        );
        assert_eq!(
            parse_range(Some("bytes=5-4"), 100),
            ByteRange::Unsatisfiable
        );
        assert_eq!(parse_range(Some("bytes=0-5,8-9"), 100), ByteRange::Full);
    }
}
