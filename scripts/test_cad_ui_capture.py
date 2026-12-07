"""Offline guard checks; never capture a screen or send app input."""
import copy
import importlib.util
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('cad_capture', ROOT / 'scripts/cad-ui-capture.py')
capture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(capture)


class SmartCutCaptureGuards(unittest.TestCase):
    def selection(self):
        return {'app': 'process:' + capture.ALLOWED, 'id': 12345, 'title': capture.ALLOWED_TITLE}

    def test_only_project_debug_executable_is_eligible(self):
        capture.validate_selection(self.selection())
        for exe in [r'C:\Windows\notepad.exe', r'C:\Other\smart-cut-quote.exe', capture.ALLOWED + '.other']:
            with self.subTest(exe=exe), self.assertRaisesRegex(RuntimeError, 'EXE_MISMATCH'):
                capture.validate_selection({**self.selection(), 'app': 'process:' + exe})

    def test_console_window_and_other_titles_reject(self):
        for title in [capture.ALLOWED, 'Other title', '', capture.ALLOWED_TITLE + ' - other']:
            with self.subTest(title=title), self.assertRaisesRegex(RuntimeError, 'TITLE_MISMATCH'):
                capture.validate_selection({**self.selection(), 'title': title})

    def test_native_object_requires_process_identity(self):
        with self.assertRaisesRegex(RuntimeError, 'EXE_MISMATCH'):
            capture.validate_selection({**self.selection(), 'app': 'other-app'})

    def test_selection_age_rejects_stale_and_future(self):
        for age in [-1, 120.001, 3600]:
            with self.subTest(age=age), self.assertRaisesRegex(RuntimeError, 'STALE_NATIVE_SELECTION'):
                capture.validate_age(age)
        capture.validate_age(0)
        capture.validate_age(120)

    def test_output_must_be_inside_project_evidence(self):
        self.assertEqual(capture.validate_output_dir(ROOT / 'debug_output/cad-mvp/test'),
                         (ROOT / 'debug_output/cad-mvp/test').resolve())
        for directory in [ROOT, ROOT / 'scripts', ROOT.parent / 'external', ROOT / 'debug_output/../../external']:
            with self.subTest(directory=directory), self.assertRaisesRegex(RuntimeError, 'OUTPUT_OUTSIDE_EVIDENCE'):
                capture.validate_output_dir(directory)

    def test_only_unique_native_match_is_accepted(self):
        self.assertEqual(capture.unique_target([456]), 456)
        for matches in [[], [456, 789]]:
            with self.subTest(matches=matches), self.assertRaisesRegex(RuntimeError, 'TARGET_NOT_UNIQUE'):
                capture.unique_target(matches)

    def test_exact_returned_selection_disambiguates_same_title_windows(self):
        self.assertEqual(capture.selected_target([456, 789], 789), 789)
        for matches, selected in [([456], 789), ([], 789), ([456, 789], None), ([456], True)]:
            with self.subTest(matches=matches, selected=selected), self.assertRaises(RuntimeError):
                capture.selected_target(matches, selected)

    def test_only_exact_observed_transparent_indicator_is_exempt(self):
        observed = {'class': 'CodexComputerUseCursorOverlay',
                    'identity': {'executable': str(pathlib.Path.home() / r'AppData\Local\OpenAI\Codex\runtimes\cua_node\example\node_modules\@oai\sky\bin\windows\codex-computer-use.exe')},
                    'style_ex': '0x80800a8', 'layered_attributes_available': True, 'layered_flags': 3}
        self.assertTrue(capture.known_tool_indicator(observed))
        for key, value in [('class', 'OtherWindow'), ('style_ex', '0x8'),
                           ('layered_attributes_available', False), ('layered_flags', 2),
                           ('identity', {'executable': r'C:\Other\codex-computer-use.exe'})]:
            item = copy.deepcopy(observed)
            item[key] = value
            with self.subTest(key=key):
                self.assertFalse(capture.known_tool_indicator(item))


if __name__ == '__main__':
    unittest.main(verbosity=2)
