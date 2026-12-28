"""Сопоставление прежних точек и менеджеров с порталом."""
from app.import_legacy import match, pairs


def people(*names):
    return [{"id": i, "name": n} for i, n in enumerate(names)]


def test_match_by_words_manual_and_unknown():
    new = people("Иванова Анна", "Кето Гогуа", "Анна Петрова", "Мария")
    old = people("анна  иванова", "Кето", "Анна", "Маша", "Никто")
    found, unknown = match(old, new, {"Маша": "Мария"})
    assert {k: v["name"] for k, v in found.items()} == {0: "Иванова Анна", 1: "Кето Гогуа", 3: "Мария"}
    # «Анна» подходит двоим — не угадываем.
    assert unknown == ["Анна", "Никто"]


def test_pairs():
    assert pairs(["Ваке = Lady Stretch Vake"]) == {"Ваке": "Lady Stretch Vake"}
