"""Settings › Appearance › Gecko, and what the button under the extensions is called."""
from lib import edit


def run():
    edit(
        "features/settings/src/types.rs",
        ("""named_enum! {
    /// Settings › Appearance › Screen reader""", """named_enum! {
    /// Settings › Appearance › Gecko: how much of it there is behind the window.
    Gecko {
        Lively => "lively", "rune.gecko.lively",
        Calm => "calm", "rune.gecko.calm",
        Off => "off", "rune.gecko.off",
    } default Lively
}

named_enum! {
    /// Settings › Appearance › Screen reader"""),
    )
    edit(
        "features/settings/src/lib.rs",
        ("FONT_SIZE_MIN, Font, NotifyKind,", "FONT_SIZE_MIN, Font, Gecko, NotifyKind,"),
        ("    pub reduce_motion: ReduceMotion,\n", "    pub reduce_motion: ReduceMotion,\n    /// The gecko behind the window.\n    pub gecko: Gecko,\n"),
        ("            reduce_motion: ReduceMotion::default(),\n", "            reduce_motion: ReduceMotion::default(),\n            gecko: Gecko::default(),\n"),
        ('        m.insert("reduceMotion".into(), json!(self.reduce_motion.name()));\n', '        m.insert("reduceMotion".into(), json!(self.reduce_motion.name()));\n        m.insert("gecko".into(), json!(self.gecko.name()));\n'),
        ('            reduce_motion: ReduceMotion::parse(v["reduceMotion"].as_str()),\n', '            reduce_motion: ReduceMotion::parse(v["reduceMotion"].as_str()),\n            gecko: Gecko::parse(v["gecko"].as_str()),\n'),
    )
    edit(
        "features/settings/src/pages/appearance.rs",
        ("    CODE_FONTS, Font, ReduceMotion,", "    CODE_FONTS, Font, Gecko, ReduceMotion,"),
        ("const SCREEN_READER: PreferenceRow =", """const GECKO: PreferenceRow = PreferenceRow::select(
    PreferencePage::Appearance,
    PreferenceKey::new("settings-gecko", "settings-gecko-select"),
    key!("rune.gecko.title"),
    RowDescription::Static(key!("rune.gecko.description")),
    |_| map_options(&Gecko::ALL, Gecko::name, Gecko::label),
    ChoiceCurrent::Static(|s| s.gecko.name()),
    ChoiceWrite::Setting(|s, id| s.gecko = Gecko::parse(Some(id))),
)
.keywords("animal mascot dots background animation");

const SCREEN_READER: PreferenceRow ="""),
        ("&[COLOR_SCHEME, REDUCE_MOTION,", "&[COLOR_SCHEME, GECKO, REDUCE_MOTION,"),
        ("        ops.pref_row(p, &REDUCE_MOTION),\n", "        ops.pref_row(p, &GECKO),\n        ops.pref_row(p, &REDUCE_MOTION),\n"),
    )
    edit("features/settings/src/pages/extensions.rs", ('t!("settings.extensions.manageConfig")', 't!("rune.settings.file")'))
    edit("features/settings/src/pages/project_extensions.rs", ('t!("settings.extensions.manageConfig")', 't!("rune.settings.file.project")'))
