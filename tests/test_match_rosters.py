import unittest
from types import SimpleNamespace
from backend.match_rosters import match_squad


class MatchRosterTests(unittest.TestCase):
    def test_lineup_is_scoped_to_team_and_exact_date(self):
        squad = match_squad('Hull City', '2023-04-07')
        self.assertEqual(next(p['name'] for p in squad if p['jersey_no'] == 7), 'Ozan Tufan')
        self.assertEqual(match_squad('Hull City', '2023-04-08'), [])
        self.assertEqual(match_squad('Unknown Team', '2023-04-07'), [])

    def test_missing_explicit_squad_does_not_fall_back_to_current_roster(self):
        from main import _team_squads
        self.assertEqual(_team_squads(SimpleNamespace(squads={1: []}), {1: 'Hull City'}), {1: []})

    def test_invalid_date_cannot_be_used_as_path(self):
        with self.assertRaises(ValueError):
            match_squad('Hull City', '../2023-04-07')

    def test_ordinary_words_are_not_a_player_mention(self):
        from commentary import Word, find_mentions
        squad = {1: [{'name': 'Ryan Woods', 'jersey_no': 15}]}
        self.assertEqual(find_mentions([Word(0,1,'words')], squad), [])
        names = find_mentions([Word(0,1,'Ryan'), Word(1,2,'Woods')], squad)
        self.assertEqual(names[0].candidates[0].name, 'Ryan Woods')

    def test_speech_vocabulary_is_spelling_context_only(self):
        from unittest.mock import patch, Mock
        from commentary.transcribe import transcribe_video
        model = Mock()
        model.transcribe.return_value = ([], SimpleNamespace(language='en'))
        with patch('commentary.transcribe.extract_audio', return_value=True):
            transcribe_video('video.mp4', model, vocabulary=['Player One', 'Player One', 'Player Two'])
        self.assertEqual(model.transcribe.call_args.kwargs['initial_prompt'], 'Player One, Player Two')

    def test_speech_filter_can_be_disabled_without_changing_model_or_prompt(self):
        from unittest.mock import patch, Mock
        from commentary.transcribe import transcribe_video
        model = Mock()
        model.transcribe.return_value = ([], SimpleNamespace(language='en'))
        with patch('commentary.transcribe.extract_audio', return_value=True):
            transcribe_video('video.mp4', model, vad_filter=False)
        self.assertFalse(model.transcribe.call_args.kwargs['vad_filter'])
        self.assertNotIn('initial_prompt', model.transcribe.call_args.kwargs)
