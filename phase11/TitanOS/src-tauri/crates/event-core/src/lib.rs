//! event-core - the Rust side of the Titan event contract
//! (005-Event-Bus-and-IPC-Spec). Mirrors the TypeScript envelope so the
//! IPC boundary validates events against the same shape.

use serde::{Deserialize, Serialize};

/// Event priority routing (005 section 7).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum EventPriority {
    Low,
    Normal,
    High,
    Critical,
}

impl EventPriority {
    /// Parse a priority from its wire representation.
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "low" => Some(EventPriority::Low),
            "normal" => Some(EventPriority::Normal),
            "high" => Some(EventPriority::High),
            "critical" => Some(EventPriority::Critical),
            _ => None,
        }
    }

    /// Lower number = delivered first (critical first ordering).
    pub fn order(self) -> u8 {
        match self {
            EventPriority::Critical => 0,
            EventPriority::High => 1,
            EventPriority::Normal => 2,
            EventPriority::Low => 3,
        }
    }
}

/// Canonical TitanEvent envelope (005 section 5).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TitanEvent {
    pub id: String,
    #[serde(rename = "type")]
    pub event_type: String,
    pub source: String,
    pub timestamp: i64,
    pub version: u32,
    pub priority: EventPriority,
    pub payload: serde_json::Value,
}

impl TitanEvent {
    /// Validate the envelope for IPC dispatch.
    pub fn validate(&self) -> Result<(), String> {
        if self.id.is_empty() {
            return Err("event id must not be empty".to_string());
        }
        if self.event_type.is_empty() {
            return Err("event type must not be empty".to_string());
        }
        if self.source.is_empty() {
            return Err("event source must not be empty".to_string());
        }
        if self.version == 0 {
            return Err("event version must be positive".to_string());
        }
        Ok(())
    }

    /// True when the event should be persisted to the event store
    /// (005 section 9 persistence rules).
    pub fn should_persist(&self) -> bool {
        !matches!(
            self.event_type.as_str(),
            "MOUSE_MOVED" | "UI_HOVER" | "WIDGET_REFRESH" | "TEMP_METRIC"
        ) && self.priority != EventPriority::Low
    }
}

/// Sort events for delivery: critical first, then high, normal, low.
pub fn order_by_priority<T: std::ops::Deref<Target = TitanEvent>>(events: &mut Vec<T>) {
    events.sort_by_key(|event| event.priority.order());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(priority: EventPriority, event_type: &str) -> TitanEvent {
        TitanEvent {
            id: format!("evt_{event_type}"),
            event_type: event_type.to_string(),
            source: "test".to_string(),
            timestamp: 1_700_000_000_000,
            version: 1,
            priority,
            payload: serde_json::json!({}),
        }
    }

    #[test]
    fn validates_envelopes() {
        let valid = event(EventPriority::Normal, "NOTE_CREATED");
        assert!(valid.validate().is_ok());

        let mut invalid = event(EventPriority::Normal, "NOTE_CREATED");
        invalid.event_type = String::new();
        assert!(invalid.validate().is_err());
        assert!(invalid.validate().unwrap_err().contains("event type"));
    }

    #[test]
    fn parses_wire_priorities() {
        assert_eq!(EventPriority::parse("critical"), Some(EventPriority::Critical));
        assert_eq!(EventPriority::parse("unknown"), None);
        assert!(EventPriority::Critical.order() < EventPriority::Low.order());
    }

    #[test]
    fn orders_critical_first() {
        let mut events = vec![
            event(EventPriority::Low, "CPU_UPDATED"),
            event(EventPriority::Critical, "SYSTEM_ERROR"),
            event(EventPriority::Normal, "NOTE_CREATED"),
        ];
        order_by_priority(&mut events);
        assert_eq!(events[0].event_type, "SYSTEM_ERROR");
        assert_eq!(events[2].event_type, "CPU_UPDATED");
    }

    #[test]
    fn persistence_rules_follow_the_spec() {
        assert!(event(EventPriority::Normal, "NOTE_CREATED").should_persist());
        assert!(!event(EventPriority::Low, "CPU_UPDATED").should_persist());
        assert!(!event(EventPriority::Normal, "MOUSE_MOVED").should_persist());
    }

    #[test]
    fn serializes_the_wire_envelope() {
        let json = serde_json::to_value(event(EventPriority::High, "APP_CRASHED")).unwrap();
        assert_eq!(json["type"], "APP_CRASHED");
        assert_eq!(json["priority"], "High");
    }
}
