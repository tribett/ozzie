//! Whether a check's answer may still be on its way to the page. The webview turns every role, room, follow-up, form,
//! signup, Check-Ins event, group and event into a label before anything is sent, by its own rules, and only it knows them
//! all. So nothing here looks for a name in a request, or remembers one: while a check has just ended, a question or a note
//! isn't sent (`names-changed`), and the page looks again with what that check named and hands it over once more. Any
//! check counts, whether it named anything new or not: the page forgets names Ozzie read before, when a service is no
//! longer watched or its own window starts again (Codex reviews 49 to 51).
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// How long a check's answer may take to reach the page and be read there.
pub const ON_ITS_WAY: Duration = Duration::from_secs(5);

#[derive(Default)]
struct Answers {
    /// Checks read, their answers not handed over yet.
    open: usize,
    /// When the last one was.
    last: Option<Instant>,
}
#[derive(Clone, Default)]
pub struct JustRead(Arc<Mutex<Answers>>);
/// One check that was read, until its answer is handed to the page (dropped).
pub struct HandingOver(JustRead);

impl JustRead {
    fn answers(&self) -> MutexGuard<'_, Answers> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    /// A check was read: hold this until its answer is on its way.
    #[must_use]
    pub fn handing_over(&self) -> HandingOver {
        self.answers().open += 1;
        HandingOver(self.clone())
    }
    /// Whether one is being handed over, or was at `since` or later.
    pub fn since(&self, since: Instant) -> bool {
        let answers = self.answers();
        answers.open > 0 || answers.last.is_some_and(|last| last >= since)
    }
}
impl Drop for HandingOver {
    fn drop(&mut self) {
        let mut answers = self.0.answers();
        answers.open = answers.open.saturating_sub(1);
        answers.last = Some(Instant::now());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_check_counts_from_when_it_is_read_until_after_its_answer_is_handed_over() {
        let read = JustRead::default();
        let began = Instant::now();
        assert!(!read.since(began));
        let (first, second) = (read.handing_over(), read.clone().handing_over());
        let later = Instant::now() + Duration::from_secs(60);
        assert!(read.since(later));
        drop(first);
        assert!(read.since(later));
        drop(second);
        assert!(read.since(began) && !read.since(later));
        // The same church read again counts again.
        let again = Instant::now();
        drop(read.handing_over());
        assert!(read.since(again));
    }
}
