"""Upstream interface switches, with this project's detector defaults."""
import tempfile
import unittest
from pathlib import Path
from feature_flags import FEATURES, load_features, visible_event_types, separate_reels_enabled

DEFAULTS = {feature.key: feature.default for feature in FEATURES}


class InterfaceSwitchTests(unittest.TestCase):
    def test_interface_switches_are_independent(self):
        keys = ['authentication', 'refresh_player_samples', 'batch_uploads', 'show_assister_on_goal', 'summary_team_filter', 'summary_team_chips', 'save_written_summary', 'show_goal_build_up', 'show_pass_count', 'show_pass_details', 'team_performance', 'player_performance', 'performance_search', 'performance_include_assisters', 'team_performance_chart', 'player_performance_chart', 'show_teams_initially', 'show_team_chart_initially', 'show_players_initially', 'show_player_chart_initially', 'player_team_filter', 'player_full_name_match', 'player_reference_images', 'show_history_events', 'home_highlights', 'all_match_highlights', 'master_highlights', 'delete_match', 'favorite_matches', 'favorite_matches_backend', 'guest_favorites_backend', 'separate_goal_foul_reels']
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "features.yaml"
            for key in keys:
                for enabled in (True, False):
                    with self.subTest(key=key, enabled=enabled):
                        path.write_text(f"{key}:\n  enabled: {enabled}\n", encoding="utf-8")
                        flags = load_features(path, log=False)
                        self.assertEqual(flags, {**DEFAULTS, key: enabled})
                        self.assertEqual(visible_event_types(flags), visible_event_types(DEFAULTS))
                        self.assertEqual(separate_reels_enabled(flags),
                                         flags["highlight_clips"] and flags["separate_goal_foul_reels"])
