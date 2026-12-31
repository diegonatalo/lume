//! Whether the window may close now, or the page has to ask first because something would be lost.
//! The page may be stuck, so the window does not depend on it: a request it never showed is not
//! held a second time.

use std::time::{Duration, Instant};

/// Time for the page to show the question. It also covers a double click on the close button.
const TIME_TO_ASK: Duration = Duration::from_secs(2);

#[derive(Debug, Default)]
pub struct Closing {
    /// The preset editor has changes that were not saved.
    pub unsaved: bool,
    /// The first request the page has not shown yet.
    waiting: Option<Instant>,
}

impl Closing {
    /// The person asked to close the window. False: the page asks them about it.
    pub fn request(&mut self, applying: bool, now: Instant) -> bool {
        if !self.unsaved && !applying {
            return true;
        }
        now.duration_since(*self.waiting.get_or_insert(now)) >= TIME_TO_ASK
    }

    /// The question is on the screen.
    pub fn asked(&mut self) {
        self.waiting = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closes_right_away_when_there_is_nothing_to_lose() {
        let now = Instant::now();
        assert!(Closing::default().request(false, now));
        assert!(!Closing::default().request(true, now));
        assert!(!Closing { unsaved: true, ..Closing::default() }.request(false, now));
    }

    #[test]
    fn asks_as_many_times_as_the_person_tries_while_the_page_answers() {
        let mut closing = Closing { unsaved: true, ..Closing::default() };
        let start = Instant::now();
        for minutes in 0..3 {
            assert!(!closing.request(false, start + Duration::from_secs(60 * minutes)));
            closing.asked();
        }
        // Saved in the meantime.
        closing.unsaved = false;
        assert!(closing.request(false, start));
    }

    #[test]
    fn closes_on_the_next_try_when_the_page_does_not_answer() {
        let mut closing = Closing::default();
        let start = Instant::now();
        assert!(!closing.request(true, start));
        // A double click is a single request.
        assert!(!closing.request(true, start + Duration::from_millis(300)));
        assert!(closing.request(true, start + TIME_TO_ASK));
    }
}
