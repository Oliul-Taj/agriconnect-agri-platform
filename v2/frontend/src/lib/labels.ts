import { Tone, useKit } from "../kit/ui";

export const voucherStatus: Record<string, [string, string, Tone]> = {
  pending: ["Waiting for approval", "অনুমোদনের অপেক্ষায়", "warn"],
  issued: ["Ready to collect", "নেওয়ার জন্য প্রস্তুত", "brand"],
  part_redeemed: ["Partly collected", "আংশিক নেওয়া হয়েছে", "brand"],
  redeemed: ["Collected", "নেওয়া হয়েছে", "ok"],
  rejected: ["Rejected", "বাতিল করা হয়েছে", "danger"],
  cancelled: ["Cancelled", "প্রত্যাহার", "plain"],
};
export const caseStatus: Record<string, [string, string, Tone]> = {
  advised: ["First steps given", "প্রাথমিক পরামর্শ দেওয়া", "ok"],
  review: ["With agronomist", "কৃষিবিদের কাছে", "warn"],
  closed: ["Answered", "উত্তর দেওয়া হয়েছে", "ok"],
};
export const DISTRICT_BN: Record<string, string> = {
  Mymensingh: "ময়মনসিংহ",
  Bogra: "বগুড়া",
  Munshiganj: "মুন্সিগঞ্জ",
  Rajshahi: "রাজশাহী",
  Jessore: "যশোর",
  Rangpur: "রংপুর",
};
export const CROPS: Record<string, [string, string]> = {
  rice: ["Rice", "ধান"],
  potato: ["Potato", "আলু"],
  jute: ["Jute", "পাট"],
  tomato: ["Tomato", "টমেটো"],
  brinjal: ["Brinjal", "বেগুন"],
  mango: ["Mango", "আম"],
};
export const ITEMS: Record<string, string> = { Urea: "ইউরিয়া", "Certified seed": "প্রত্যয়িত বীজ" };
const UNITS: Record<string, string> = { kg: "কেজি", bag: "বস্তা", litre: "লিটার" };
export function useLabels() {
  const { t } = useKit();
  return {
    crop: (c: string) => (CROPS[c] ? t(...CROPS[c]) : c),
    item: (i: string) => t(i, ITEMS[i] ?? i),
    unit: (u: string) => t(u, UNITS[u] ?? u),
    district: (d: string) => t(d, DISTRICT_BN[d] ?? d),
  };
}
