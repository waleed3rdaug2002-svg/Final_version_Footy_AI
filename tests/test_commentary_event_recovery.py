"""Missed-event recovery requires affirmative speech and visual support."""
import unittest

from commentary.transcribe import Word
from spotting.fusion import recover_commentary_goals
from spotting.match_events import recover_commentary_fouls


def say(text, start):
    return [Word(start + i * .18, start + i * .18 + .15, word)
            for i, word in enumerate(text.split())]


def spot(kind, seconds, confidence=.6):
    return dict(event=kind, frame=round(seconds * 25), confidence=confidence)


class GoalRecoveryTests(unittest.TestCase):
    def test_converted_penalty_requires_visual_support(self):
        words = say('Smith steps up and scores a penalty', 49)
        self.assertEqual(len(recover_commentary_goals([], [spot('penalty', 49)], 25, words)), 1)
        self.assertEqual(recover_commentary_goals([], [], 25, words), [])
    def test_completed_goal_with_visual_penalty(self):
        events = recover_commentary_goals([], [spot('penalty', 49, .192)], 25,
                                         say('Chelsea at last get that second goal', 51.5))
        self.assertEqual([(e['event'], e['frame']) for e in events], [('goal', 1225)])
        self.assertEqual(events[0]['participants'], [])

    def test_negative_historical_hypothetical_and_award_only_are_not_goals(self):
        for sentence in ["It is not a goal", "If he scores a goal", "He scored a goal yesterday",
                         "He scored a goal last week", "They need that second goal",
                         "It's a penalty", "He almost scored a goal", "It's a goal?",
                         "It is a goal but it is disallowed", "What a goal",
                         "He didn't get a goal", "He hasn't scored a goal",
                         "He scored a goal last time", "Replay he scored a goal",
                         "He gets a goal kick", "That's a goal kick", "He scored a goal last night"]:
            with self.subTest(sentence=sentence):
                self.assertEqual(recover_commentary_goals([], [spot('penalty', 49)], 25,
                                                          say(sentence, 50)), [])

    def test_no_visual_evidence_no_goal(self):
        words = say('They get that second goal', 50)
        self.assertEqual(recover_commentary_goals([], [], 25, words), [])
        self.assertEqual(recover_commentary_goals([], [spot('penalty', 49, .09)], 25, words), [])
        self.assertEqual(recover_commentary_goals([], [spot('penalty', 10)], 25, words), [])

    def test_deduplicates_existing_goal_and_repeated_penalty_peaks(self):
        words = say('They get that second goal', 50)
        existing = [spot('goal', 49)]
        kicks = [spot('penalty', 49), spot('penalty', 50)]
        self.assertEqual(recover_commentary_goals(existing, kicks, 25, words), existing)
        self.assertEqual(len(recover_commentary_goals([], kicks, 25, words)), 1)


class FoulRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.spotted = [spot('shot_off_target', 5.52), spot('penalty', 41)]
        self.words = say('Oh has he brought him down? He has! It is a penalty', 6)

    def test_affirmed_contact_visual_action_and_penalty(self):
        diagnostics = []
        result = recover_commentary_fouls([], self.spotted, 25, self.words, diagnostics)
        self.assertEqual([(e['event'], e['frame']) for e in result], [('foul', 138)])
        self.assertEqual(result[0]['participants'], [])
        self.assertTrue(diagnostics[0]['accepted'])

    def test_each_evidence_source_is_required(self):
        for spotted, words in [(self.spotted[:1], self.words),
                               (self.spotted[1:], self.words),
                               (self.spotted, say('It is a penalty', 6)),
                               (self.spotted, say('He brought him down', 6)),
                               (self.spotted, say('He brought the ball down. It is a penalty', 6)),
                               (self.spotted, say('Has he brought him down? It is a penalty', 6)),
                               (self.spotted, say('He has not brought him down. It is a penalty', 6)),
                               (self.spotted, say('If he brought him down it is a penalty', 6))]:
            with self.subTest(words=[w.text for w in words], spotted=spotted):
                self.assertEqual(recover_commentary_fouls([], spotted, 25, words), [])

    def test_handball_penalty_does_not_fabricate_contact_foul(self):
        self.assertEqual(recover_commentary_fouls([], self.spotted, 25,
                                                say('Handball! It is a penalty', 6)), [])

    def test_later_questioned_award_and_contracted_negation_do_not_confirm_foul(self):
        for words in [say('He brings him down.', 5) + say("That's a penalty?", 7),
                      say("He hasn't brought him down. It is a penalty", 5)]:
            self.assertEqual(recover_commentary_fouls([], self.spotted, 25, words), [])

    def test_one_penalty_cannot_support_two_replayed_challenges(self):
        spotted = self.spotted + [spot('shot_on_target', 15.52)]
        words = self.words + say('He brought him down. It is a penalty', 16)
        self.assertEqual(len(recover_commentary_fouls([], spotted, 25, words)), 1)

    def test_existing_foul_is_not_duplicated(self):
        events = [spot('foul', 6)]
        self.assertEqual(recover_commentary_fouls(events, self.spotted, 25, self.words), events)


if __name__ == '__main__':
    unittest.main()
