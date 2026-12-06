//! workspace-core - Rust side of the workspace session model
//! (004-Database-Spec workspace tables, 008 panel layout). The Phase 3
//! database layer persists these structures into workspace_sessions.

use serde::{Deserialize, Serialize};

/// Split direction for workspace panel layouts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PanelDirection {
    Row,
    Column,
}

/// A workspace pane hosting tabs.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaneNode {
    pub id: String,
    pub tabs: Vec<OpenTab>,
    #[serde(rename = "activeTabId")]
    pub active_tab_id: Option<String>,
}

/// A split container holding child panels.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SplitNode {
    pub id: String,
    pub direction: PanelDirection,
    pub children: Vec<PanelNode>,
    pub sizes: Vec<f64>,
}

/// Recursive workspace panel tree.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum PanelNode {
    Pane(PaneNode),
    Split(SplitNode),
}

/// A tab opened inside a pane.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenTab {
    pub id: String,
    #[serde(rename = "windowId")]
    pub window_id: String,
    #[serde(rename = "appId")]
    pub app_id: String,
    pub title: String,
    #[serde(rename = "openedAt")]
    pub opened_at: i64,
}

impl PanelNode {
    /// Count all open tabs in the tree.
    pub fn tab_count(&self) -> usize {
        match self {
            PanelNode::Pane(pane) => pane.tabs.len(),
            PanelNode::Split(split) => split.children.iter().map(PanelNode::tab_count).sum(),
        }
    }

    /// Whether any tab in the tree hosts the given app.
    pub fn hosts_app(&self, app_id: &str) -> bool {
        match self {
            PanelNode::Pane(pane) => pane.tabs.iter().any(|tab| tab.app_id == app_id),
            PanelNode::Split(split) => split.children.iter().any(|child| child.hosts_app(app_id)),
        }
    }

    /// Validate the tree structure: splits have 2+ children and matching sizes.
    pub fn validate(&self) -> Result<(), String> {
        match self {
            PanelNode::Pane(pane) => {
                if pane.id.is_empty() {
                    return Err("pane id must not be empty".to_string());
                }
                if let Some(active) = &pane.active_tab_id {
                    if !pane.tabs.iter().any(|tab| &tab.id == active) {
                        return Err(format!(
                            "pane {} active tab {active} is not part of its tabs",
                            pane.id
                        ));
                    }
                }
                Ok(())
            }
            PanelNode::Split(split) => {
                if split.children.len() < 2 {
                    return Err(format!("split {} requires at least 2 children", split.id));
                }
                if split.children.len() != split.sizes.len() {
                    return Err(format!(
                        "split {} sizes ({}) must match children ({})",
                        split.id,
                        split.sizes.len(),
                        split.children.len()
                    ));
                }
                for child in &split.children {
                    child.validate()?;
                }
                Ok(())
            }
        }
    }
}

/// Serialize a session for storage (007 migration runner contract).
pub fn serialize_session(root: &PanelNode) -> String {
    serde_json::to_string(root).expect("panel trees are serializable")
}

/// Deserialize and validate a stored session.
pub fn deserialize_session(raw: &str) -> Result<PanelNode, String> {
    let node: PanelNode = serde_json::from_str(raw).map_err(|error| error.to_string())?;
    node.validate()?;
    Ok(node)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tab(id: &str, app_id: &str) -> OpenTab {
        OpenTab {
            id: id.to_string(),
            window_id: format!("win-{id}"),
            app_id: app_id.to_string(),
            title: id.to_string(),
            opened_at: 1_700_000_000_000,
        }
    }

    fn pane(id: &str, tabs: Vec<OpenTab>) -> PanelNode {
        PanelNode::Pane(PaneNode {
            id: id.to_string(),
            active_tab_id: tabs.last().map(|tab| tab.id.clone()),
            tabs,
        })
    }

    #[test]
    fn counts_tabs_and_finds_apps() {
        let root = PanelNode::Split(SplitNode {
            id: "split-1".to_string(),
            direction: PanelDirection::Row,
            children: vec![pane("p1", vec![tab("t1", "titan.welcome")]), pane("p2", vec![])],
            sizes: vec![50.0, 50.0],
        });
        assert_eq!(root.tab_count(), 1);
        assert!(root.hosts_app("titan.welcome"));
        assert!(!root.hosts_app("titan.settings"));
    }

    #[test]
    fn validates_tree_invariants() {
        let valid = PanelNode::Split(SplitNode {
            id: "s".to_string(),
            direction: PanelDirection::Column,
            children: vec![pane("p1", vec![]), pane("p2", vec![])],
            sizes: vec![60.0, 40.0],
        });
        assert!(valid.validate().is_ok());

        let mismatched_sizes = PanelNode::Split(SplitNode {
            id: "s".to_string(),
            direction: PanelDirection::Column,
            children: vec![pane("p1", vec![]), pane("p2", vec![])],
            sizes: vec![100.0],
        });
        assert!(mismatched_sizes.validate().is_err());

        let dangling_active = PanelNode::Pane(PaneNode {
            id: "p".to_string(),
            tabs: vec![],
            active_tab_id: Some("missing".to_string()),
        });
        assert!(dangling_active.validate().is_err());
    }

    #[test]
    fn round_trips_through_the_wire_format() {
        let root = PanelNode::Split(SplitNode {
            id: "s".to_string(),
            direction: PanelDirection::Row,
            children: vec![
                pane("p1", vec![tab("t1", "titan.welcome")]),
                pane("p2", vec![tab("t2", "titan.settings")]),
            ],
            sizes: vec![70.0, 30.0],
        });
        let restored = deserialize_session(&serialize_session(&root)).expect("round trip");
        assert_eq!(restored.tab_count(), 2);
    }

    #[test]
    fn rejects_corrupted_sessions() {
        assert!(deserialize_session("not json").is_err());
        assert!(deserialize_session(r#"{"type":"nonsense"}"#).is_err());
    }
}
