//! A Church rules file: only a file of the closed shape is ever written, it is written to exactly the place chosen and
//! never through a link, and a chosen file is read only as a regular file within the size. Fictional data only.
use super::*;

/// The file core/test/rules-file.test.ts saves for its fictional church (the same text, byte for byte).
const SAVED: &str = include_str!("../../../../core/test/fixtures/rules-file/example.json");

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("ozzie-rules-file-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}
fn with(edit: impl FnOnce(&mut serde_json::Value)) -> String {
    let mut value: serde_json::Value = serde_json::from_str(SAVED).unwrap();
    edit(&mut value);
    value.to_string()
}

#[test]
fn a_file_ozzie_makes_is_one_it_saves() {
    assert_eq!(check_outgoing(SAVED), Ok(()));
}

#[test]
fn nothing_about_one_person_or_a_typed_note_is_ever_saved() {
    let person = with(|v| v["stop"][0]["scope"]["person_id"] = "990001".into());
    assert_eq!(check_outgoing(&person), Err(RulesFileError::NotRules));
    let note = with(|v| v["always"][0]["note"] = "Jordan Vale is away".into());
    assert_eq!(check_outgoing(&note), Err(RulesFileError::NotRules));
    let step = with(|v| v["stop"][0]["scope"]["step_id"] = "2211636".into());
    assert_eq!(check_outgoing(&step), Err(RulesFileError::NotRules));
    let corrections = with(|v| v["corrections"] = serde_json::json!([]));
    assert_eq!(check_outgoing(&corrections), Err(RulesFileError::NotRules));
    let deep = with(|v| v["kids"][0]["name"] = serde_json::json!({ "person_id": "990001" }));
    assert_eq!(check_outgoing(&deep), Err(RulesFileError::NotRules));
    // Each level has its own fields only, and plain values (review L4): a field allowed elsewhere is refused here.
    let misplaced = with(|v| v["stop"][0]["scope"]["kind"] = "streak".into());
    assert_eq!(check_outgoing(&misplaced), Err(RulesFileError::NotRules));
    let label_in_kids = with(|v| v["kids"][0]["team"] = "Nursery".into());
    assert_eq!(
        check_outgoing(&label_in_kids),
        Err(RulesFileError::NotRules)
    );
    let nested = with(|v| v["stop"][0]["labels"]["team"] = serde_json::json!(["Jordan Vale"]));
    assert_eq!(check_outgoing(&nested), Err(RulesFileError::NotRules));
    let not_a_list = with(|v| v["notices"] = serde_json::json!({ "kind": "streak" }));
    assert_eq!(check_outgoing(&not_a_list), Err(RulesFileError::NotRules));
}

#[test]
fn only_a_church_rules_file_of_this_version_is_saved() {
    assert_eq!(check_outgoing("not json"), Err(RulesFileError::NotRules));
    assert_eq!(check_outgoing("[]"), Err(RulesFileError::NotRules));
    assert_eq!(
        check_outgoing(&with(|v| v["format"] = "other".into())),
        Err(RulesFileError::NotRules)
    );
    assert_eq!(
        check_outgoing(&with(|v| v["version"] = 2.into())),
        Err(RulesFileError::NotRules)
    );
    let missing = with(|v| {
        v.as_object_mut().unwrap().remove("notices");
    });
    assert_eq!(check_outgoing(&missing), Err(RulesFileError::NotRules));
    let big = with(|v| v["kids"][0]["name"] = "x".repeat(MAX_BYTES).into());
    assert_eq!(check_outgoing(&big), Err(RulesFileError::TooLarge));
}

#[test]
fn it_writes_exactly_the_place_chosen_and_never_through_a_link() {
    let dir = scratch("write");
    let chosen = dir.join("Church rules.json");
    write_chosen(&chosen, SAVED).unwrap();
    assert_eq!(std::fs::read_to_string(&chosen).unwrap(), SAVED);
    // The save panel already asked before replacing a file there: it is replaced whole.
    write_chosen(&chosen, "{}").unwrap();
    assert_eq!(std::fs::read_to_string(&chosen).unwrap(), "{}");
    // Nothing else is written beside it.
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);

    let elsewhere = dir.join("elsewhere.txt");
    std::fs::write(&elsewhere, "keep me").unwrap();
    let link = dir.join("link.json");
    std::os::unix::fs::symlink(&elsewhere, &link).unwrap();
    assert_eq!(write_chosen(&link, SAVED), Err(RulesFileError::NotSaved));
    assert_eq!(std::fs::read_to_string(&elsewhere).unwrap(), "keep me");
    let folder = dir.join("folder.json");
    std::fs::create_dir(&folder).unwrap();
    assert_eq!(write_chosen(&folder, SAVED), Err(RulesFileError::NotSaved));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn it_reads_a_chosen_file_only_as_a_regular_file_within_the_size() {
    let dir = scratch("read");
    let chosen = dir.join("Church rules.json");
    std::fs::write(&chosen, SAVED).unwrap();
    assert_eq!(read_chosen(&chosen).unwrap(), SAVED);
    let link = dir.join("link.json");
    std::os::unix::fs::symlink(&chosen, &link).unwrap();
    assert_eq!(read_chosen(&link), Err(RulesFileError::NotRead));
    assert_eq!(read_chosen(&dir), Err(RulesFileError::NotRead));
    assert_eq!(
        read_chosen(&dir.join("gone.json")),
        Err(RulesFileError::NotRead)
    );
    let big = dir.join("big.json");
    std::fs::write(&big, vec![b' '; MAX_BYTES + 1]).unwrap();
    assert_eq!(read_chosen(&big), Err(RulesFileError::TooLarge));
    let binary = dir.join("binary.json");
    std::fs::write(&binary, [0xff, 0xfe, 0x00]).unwrap();
    assert_eq!(read_chosen(&binary), Err(RulesFileError::NotRules));
    let _ = std::fs::remove_dir_all(&dir);
}
