//! Тактильный отклик трекпада (macOS).
use objc2_app_kit::{
    NSHapticFeedbackManager, NSHapticFeedbackPattern, NSHapticFeedbackPerformanceTime,
    NSHapticFeedbackPerformer,
};

pub fn perform(kind: &str) {
    let pattern = if kind == "done" {
        NSHapticFeedbackPattern::LevelChange
    } else {
        NSHapticFeedbackPattern::Generic
    };
    NSHapticFeedbackManager::defaultPerformer().performFeedbackPattern_performanceTime(
        pattern,
        NSHapticFeedbackPerformanceTime::Now,
    );
}
