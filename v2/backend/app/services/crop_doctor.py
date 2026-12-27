"""Symptom triage. Ranks likely conditions; it never recommends a pesticide.

Only non-chemical first steps are shown automatically. Anything uncertain, and every chemical
recommendation, goes to a human agronomist. Cards must be signed off by a qualified agronomist
against current DAE / BRRI / BARI guidance before field use.
"""
from __future__ import annotations

import io

from PIL import Image, ImageFilter, ImageStat

REVIEW_BELOW = 0.75
CROPS = {"rice": ("Rice", "ধান"), "potato": ("Potato", "আলু"), "jute": ("Jute", "পাট"),
         "tomato": ("Tomato", "টমেটো"), "brinjal": ("Brinjal", "বেগুন"), "mango": ("Mango", "আম")}
SYMPTOMS = {
    "spindle_spots": ("Eye-shaped spots, grey centre", "চোখের মতো দাগ, মাঝখান ধূসর"),
    "neck_rot": ("Neck or node turned brown and broke", "শিষের গোড়া বা গিঁট বাদামি হয়ে ভাঙা"),
    "hopper_burn": ("Round patches dried like burnt", "গোল হয়ে পুড়ে যাওয়ার মতো শুকানো"),
    "insects_at_base": ("Small brown insects at plant base", "গাছের গোড়ায় ছোট বাদামি পোকা"),
    "leaf_edge_dry": ("Leaf edges yellow, wavy and dry", "পাতার কিনারা হলুদ, ঢেউয়ের মতো শুকনা"),
    "dark_wet_patches": ("Dark, water-soaked patches", "কালচে ভেজা দাগ"),
    "white_mould": ("White mould under the leaf", "পাতার নিচে সাদা ছত্রাক"),
    "ring_spots": ("Brown spots with rings", "রিংসহ বাদামি দাগ"),
    "old_leaves_yellow": ("Older leaves yellow first, evenly", "পুরোনো পাতা আগে সমানভাবে হলুদ"),
    "stunted": ("Short, weak plants", "গাছ খাটো ও দুর্বল"),
    "holes_in_fruit": ("Holes in fruit or shoot", "ফল বা ডগায় ছিদ্র"),
    "wilted_tips": ("Shoot tips wilted", "ডগা নেতিয়ে পড়া"),
    "stem_black": ("Stem black or rotting", "কাণ্ড কালো বা পচা"),
    "black_fruit_spots": ("Black sunken spots on fruit or leaf", "ফল বা পাতায় কালো বসে যাওয়া দাগ"),
    "cool_wet": ("Foggy, cool or wet for days", "কয়েকদিন কুয়াশা, ঠান্ডা বা ভেজা"),
}
# id: (en, bn, crops, {symptom: weight}, urgent, first steps en, first steps bn)
CONDITIONS = {
    "rice_blast": ("Rice blast", "ধানের ব্লাস্ট", ["rice"], {"spindle_spots": 4, "neck_rot": 3, "cool_wet": 1}, True,
        "Stop adding urea for now. Keep water standing in the field. Do not take seed from this plot.",
        "আপাতত ইউরিয়া দেওয়া বন্ধ রাখুন। জমিতে পানি ধরে রাখুন। এই জমি থেকে বীজ রাখবেন না।"),
    "brown_planthopper": ("Brown planthopper", "কারেন্ট পোকা (বাদামি গাছফড়িং)", ["rice"], {"hopper_burn": 3, "insects_at_base": 4}, True,
        "Drain the field for a few days. Part the rows so light reaches the base. Check neighbouring plots today.",
        "কয়েকদিনের জন্য জমির পানি সরিয়ে দিন। গোড়ায় আলো ঢোকার জন্য বিলিকেটে দিন। আজই পাশের জমি দেখুন।"),
    "bacterial_blight": ("Bacterial leaf blight", "ব্যাকটেরিয়াজনিত পাতা পোড়া", ["rice"], {"leaf_edge_dry": 5, "cool_wet": 1}, False,
        "Pause urea. Drain and dry the field once, then re-water. Avoid walking through wet plants.",
        "ইউরিয়া বন্ধ রাখুন। একবার জমি শুকিয়ে আবার পানি দিন। ভেজা গাছের ভেতর দিয়ে হাঁটবেন না।"),
    "late_blight": ("Late blight", "নাবি ধসা", ["potato", "tomato"], {"dark_wet_patches": 4, "white_mould": 3, "cool_wet": 2}, True,
        "Stop irrigation now. Remove and bury badly affected plants. Warn neighbours: it spreads within days.",
        "এখনই সেচ বন্ধ করুন। বেশি আক্রান্ত গাছ তুলে মাটিতে পুঁতে ফেলুন। প্রতিবেশীদের জানান, কয়েক দিনেই ছড়ায়।"),
    "early_blight": ("Early blight", "আগাম ধসা", ["potato", "tomato"], {"ring_spots": 5, "old_leaves_yellow": 1}, False,
        "Remove lower spotted leaves. Water the soil, not the leaves.", "নিচের দাগযুক্ত পাতা তুলে ফেলুন। পাতায় নয়, মাটিতে পানি দিন।"),
    "nitrogen_low": ("Nitrogen shortage", "নাইট্রোজেনের ঘাটতি", ["rice", "potato", "jute", "tomato", "brinjal"], {"old_leaves_yellow": 4, "stunted": 2}, False,
        "Ask your officer for the urea dose for your crop stage and split it. Weed first.",
        "ফসলের বয়স অনুযায়ী ইউরিয়ার মাত্রা কর্মকর্তার কাছে জেনে ভাগ করে দিন। আগে আগাছা তুলুন।"),
    "shoot_fruit_borer": ("Shoot and fruit borer", "ডগা ও ফল ছিদ্রকারী পোকা", ["brinjal"], {"holes_in_fruit": 4, "wilted_tips": 3}, False,
        "Cut and destroy wilted tips and bored fruit every week. Ask about pheromone traps.",
        "প্রতি সপ্তাহে নেতানো ডগা ও ছিদ্রযুক্ত ফল কেটে নষ্ট করুন। ফেরোমন ফাঁদ সম্পর্কে জানুন।"),
    "jute_stem_rot": ("Jute stem rot", "পাটের কাণ্ড পচা", ["jute"], {"stem_black": 5, "wilted_tips": 1}, False,
        "Pull out and burn affected plants. Drain standing water.", "আক্রান্ত গাছ তুলে পুড়িয়ে ফেলুন। জমে থাকা পানি সরান।"),
    "anthracnose": ("Anthracnose", "অ্যানথ্রাকনোজ", ["mango"], {"black_fruit_spots": 5, "cool_wet": 1}, False,
        "Prune dead twigs and collect fallen leaves and fruit.", "মরা ডাল ছাঁটুন, ঝরা পাতা ও ফল কুড়িয়ে সরান।"),
}


def triage(crop: str, symptoms: list[str]) -> tuple[list[dict], float]:
    """Returns ranked candidates and confidence (fit of the best, reduced when the runner-up is close)."""
    chosen, ranked = set(symptoms), []
    for cid, (en, bn, crops, weights, urgent, *_ ) in CONDITIONS.items():
        if crop not in crops:
            continue
        hit = sum(w for s, w in weights.items() if s in chosen)
        extra = len(chosen - set(weights))
        score = hit / (sum(weights.values()) + 1.5 * extra)
        if hit:
            ranked.append({"id": cid, "en": en, "bn": bn, "score": round(score, 2), "urgent": urgent})
    ranked.sort(key=lambda c: -c["score"])
    if not ranked:
        return [], 0.0
    second = ranked[1]["score"] if len(ranked) > 1 else 0
    return ranked[:3], round(max(0.0, ranked[0]["score"] - 0.5 * second), 2)


def first_steps(condition: str | None, lang: str) -> str:
    card = CONDITIONS.get(condition or "")
    return "" if not card else card[6 if lang == "bn" else 5]


def photo_issue(path) -> str | None:
    """Catches unusable photos while the officer is still standing in the field."""
    img = Image.open(io.BytesIO(path.read_bytes())).convert("L")
    img.thumbnail((640, 640))
    light = ImageStat.Stat(img).mean[0]
    if light < 45:
        return "dark"
    if light > 225:
        return "bright"
    edges = img.filter(ImageFilter.Kernel((3, 3), [0, 1, 0, 1, -4, 1, 0, 1, 0], offset=128)).crop((2, 2, img.width - 2, img.height - 2))
    return "blurry" if ImageStat.Stat(edges).stddev[0] < 3.0 else None
