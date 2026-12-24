import importlib.util
import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location('premium_web_build', ROOT / 'tools/premium-web-build.py')
BUILD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILD)


class PremiumWebBuildTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = (ROOT / 'index.html').read_text(encoding='utf-8')

    def test_separates_levels_demos_and_practice(self):
        public, private, names = BUILD.split_premium(self.source)
        public_js = re.search(r'<script>\s*("use strict";.*?)</script>', public, re.S)[1]
        for script in (public_js, private):
            subprocess.run(['node', '--check'], input=script, text=True, check=True)

        names = json.loads(names)
        _, _, original_levels = BUILD.read_entries(self.source, 'LEVELS', '[', BUILD.LEVEL_ENTRY)
        self.assertEqual(names, [match['name'] for match, _ in original_levels[10:]])
        self.assertEqual(public_js.count('"premiumStub":true'), len(names))
        self.assertIn('В такой карман заходят в два приёма', private)
        self.assertIn('Полный выворот: след задних колёс', private)
        self.assertIn('Регулируемые перекрёстки общего города', private)
        self.assertNotIn('В такой карман заходят в два приёма', public)
        self.assertNotIn('Полный выворот: след задних колёс', public)
        self.assertNotIn('Регулируемые перекрёстки общего города', public)
        self.assertIn('Длинный ровный откат проще разворота', public)
        self.assertNotIn('Длинный ровный откат проще разворота', private)
        self.assertIn('"practice":{"title":"светофоры"}', public)
        self.assertIn('"examRoute":true', public)

    def test_free_intersection_is_separate_from_premium_practice(self):
        public, private, names = BUILD.split_premium(self.source)
        self.assertTrue('function pddRoute(' in private and 'function pddRoute(' not in public)
        self.assertTrue('function pddBuild(' in private and 'function pddBuild(' not in public)
        self.assertTrue('function pddTrial(' in public and 'function pddTrial(' not in private)
        self.assertEqual(private.count('"kind":"route"'), 79)
        self.assertEqual(public.count('"kind":"route"'), 2)
        for qid in ('b11q15', 'b12q15'):
            self.assertTrue(f'"id":"{qid}"' in public and f'"id":"{qid}"' not in private, qid)
        for qid in ('b38q13', 'yard', 'curb'):
            self.assertTrue(f'"id":"{qid}"' in private and f'"id":"{qid}"' not in public, qid)
        self.assertTrue('"id":"b32q20"' in private and '"id":"b32q20"' not in public)
        self.assertTrue('function pddWorld(' in public, 'Гостю недоступен перекрёсток ПДД')
        for name in ('pddWorld', 'pddTicket', 'pddPhoto', 'pddGuide', 'pddTick'):
            self.assertTrue('function ' + name + '(' in public, 'Гостю нужна функция ' + name)
            self.assertFalse('function ' + name + '(' in private)
        self.assertEqual(len(json.loads(names)), 23)
        self.assertIn('Косой перекрёсток', private)
        self.assertEqual(public.count('"premiumStub":true'), 23)

    def test_separates_drivable_questions(self):
        public, private, _ = BUILD.split_premium(self.source)
        for text in ('слева подъезжает трамвай, справа грузовик', 'главная по табличке уходит направо'):
            self.assertTrue(text in public and text not in private, text)
        for text in ('Шлагбаум закрыт', 'до ближайшего рельса', 'А и В встали в 3 м',
                     'Выезжаешь со двора', 'Справа жёлтая прерывистая линия', 'справа подъехала машина ДПС'):
            self.assertTrue(text not in public and text in private, text)

    def test_preview_keeps_grading_in_private_bundle(self):
        public, private, _ = BUILD.split_premium(self.source)
        self.assertIn('pdd:guess:', public)
        self.assertNotIn('"guesses":', public)
        question = json.JSONDecoder().raw_decode(private[private.index('{"id":"b38q13"'):])[0]
        self.assertEqual(dict(zip(question['answers'], question['guesses'], strict=True)), {
            'Проеду первым': 'first', 'Только машину ДПС': 'dps', 'Обе машины': 'both',
        })
        for field in ('question', 'why', 'rule'):
            self.assertNotIn(question[field], public)
        self.assertNotIn(json.dumps(question['scene'], ensure_ascii=False, separators=(',', ':')), public)

    def test_rejects_unclassified_entry_before_paid_boundary(self):
        source = self.source.replace(
            "{ name:'11 ·",
            "makeLevel('платное содержимое'),\n{ name:'11 ·",
            1,
        )
        with self.assertRaisesRegex(ValueError, 'неожиданная запись LEVELS'):
            BUILD.split_premium(source)

    def test_rejects_changed_paywall_boundary(self):
        with self.assertRaisesRegex(ValueError, 'PAYWALL.from'):
            BUILD.split_premium(self.source.replace("product:'premium', from:10", "product:'premium', from:11", 1))


if __name__ == '__main__':
    unittest.main()
