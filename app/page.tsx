"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import JSZip from "jszip";
import { calculateBudgetTotal, calculateTotal, formatPeople } from "../src/template-fields.mjs";

type Person = { name: string; company: string; title: string };
type Dinner = {
  date: string; time: string; place: string; contact: string; phone: string; activity: string; budget: string;
  budgets: Record<string, { quantity: string; amount: string }>; guests: Person[]; hosts: Person[];
};
type Liquor = { category: string; name: string; specification: string; unit: string; quantity: string; marketPrice: string; purchasePrice: string; purpose: string };

const wordNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const emptyPerson = (): Person => ({ name: "", company: "", title: "" });
const today = new Date().toISOString().slice(0, 10);
const budgetCategories = [
  { key: "商务宴请", templateLabel: "商务宴请" }, { key: "酒水", templateLabel: "酒    水" }, { key: "接待用车", templateLabel: "接待用车" },
  { key: "住宿", templateLabel: "住    宿" }, { key: "纪念品", templateLabel: "纪 念 品" }, { key: "其它", templateLabel: "其    它" },
];
const storageKey = "finance-reimbursement-form-v2";

function money(value: string) { return Number(value || 0).toFixed(2); }
function escapeXml(value: string) { return value.replace(/[<>&'\"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c] || c)); }
function fileDate(value: string) { return value ? value.replaceAll("-", ".") : ""; }

function setParagraphText(paragraph: Element, value: string) {
  const nodes = Array.from(paragraph.getElementsByTagNameNS(wordNs, "t"));
  if (!nodes.length) return;
  nodes[0].textContent = value;
  nodes.slice(1).forEach((node) => { node.textContent = ""; });
}

function setCellText(cell: Element, value: string, doc: XMLDocument) {
  let paragraph = cell.getElementsByTagNameNS(wordNs, "p")[0];
  if (!paragraph) { paragraph = doc.createElementNS(wordNs, "w:p"); cell.appendChild(paragraph); }
  const nodes = Array.from(paragraph.getElementsByTagNameNS(wordNs, "t"));
  if (nodes.length) { setParagraphText(paragraph, value); return; }
  const run = doc.createElementNS(wordNs, "w:r"); const text = doc.createElementNS(wordNs, "w:t");
  text.setAttribute("xml:space", "preserve"); text.textContent = value; run.appendChild(text); paragraph.appendChild(run);
}

function personText(person: Person) { return [person.name, person.company, person.title].filter(Boolean).join(" "); }

function fillParticipantParagraphs(doc: XMLDocument, slotTexts: string[], people: Person[], insertBeforeText?: string) {
  const all = () => Array.from(doc.getElementsByTagNameNS(wordNs, "p"));
  const slots = slotTexts.map((text) => all().find((item) => Array.from(item.getElementsByTagNameNS(wordNs, "t")).map((n) => n.textContent || "").join("") === text)).filter((item): item is Element => Boolean(item));
  if (!slots.length) return;
  const template = slots[slots.length - 1].cloneNode(true) as Element;
  slots.forEach((slot, index) => setParagraphText(slot, people[index] ? personText(people[index]) : ""));
  if (people.length <= slots.length) return;
  const before = insertBeforeText ? all().find((item) => Array.from(item.getElementsByTagNameNS(wordNs, "t")).map((n) => n.textContent || "").join("") === insertBeforeText) : null;
  let anchor: Node = slots[slots.length - 1];
  people.slice(slots.length).forEach((person) => {
    const copy = template.cloneNode(true) as Element; setParagraphText(copy, personText(person));
    if (before?.parentNode) before.parentNode.insertBefore(copy, before); else anchor.parentNode?.insertBefore(copy, anchor.nextSibling);
    anchor = copy;
  });
}

function replaceWordParagraphs(xml: string, replacements: Array<[string, string]>, budgetRows: Array<{ templateLabel: string; quantity: string; amount: string; averageBase?: string }> = []) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const paragraphs = Array.from(doc.getElementsByTagNameNS(wordNs, "p"));
  replacements.forEach(([before, after]) => {
    const paragraph = paragraphs.find((item) => Array.from(item.getElementsByTagNameNS(wordNs, "t")).map((n) => n.textContent || "").join("") === before);
    if (paragraph) setParagraphText(paragraph, after);
  });
  budgetRows.forEach((line) => {
    const row = Array.from(doc.getElementsByTagNameNS(wordNs, "tr")).find((item) => Array.from(item.getElementsByTagNameNS(wordNs, "t")).map((n) => n.textContent || "").join("").includes(line.templateLabel));
    if (!row) return;
    const cells = Array.from(row.children).filter((node) => node.namespaceURI === wordNs && node.localName === "tc");
    const active = Number(line.amount || 0) > 0;
    setCellText(cells[1], `${line.templateLabel}是${active ? "☑否□" : "□否☑"}`, doc);
    const averageBase = line.averageBase || line.quantity;
    const hasAmount = line.amount.trim() !== "";
    setCellText(cells[3], line.quantity, doc);
    setCellText(cells[4], hasAmount ? money(line.amount) : "", doc);
    setCellText(cells[5], hasAmount && Number(averageBase) ? money(String(Number(line.amount) / Number(averageBase))) : "", doc);
  });
  return new XMLSerializer().serializeToString(doc);
}

async function loadTemplate(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("模板读取失败，请刷新网页后重试。");
  return JSZip.loadAsync(await response.arrayBuffer());
}

async function makeWord(path: string, replacements: Array<[string, string]>, filename: string, budgetRows: Array<{ templateLabel: string; quantity: string; amount: string; averageBase?: string }> = [], fillPeople?: (doc: XMLDocument) => void) {
  const zip = await loadTemplate(path);
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) throw new Error("Word 模板内容异常。");
  const xml = replaceWordParagraphs(await documentFile.async("string"), replacements, budgetRows);
  const document = new DOMParser().parseFromString(xml, "application/xml"); fillPeople?.(document);
  zip.file("word/document.xml", new XMLSerializer().serializeToString(document));
  return { filename, blob: await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }) };
}

function updateCell(xml: string, cell: string, value: string) {
  const escaped = escapeXml(value);
  const cellPattern = new RegExp(`<c([^>]*\\br=["']${cell}["'][^>]*)>[\\s\\S]*?<\\/c>`, "g");
  return xml.replace(cellPattern, (_match, attributes) => `<c${attributes.replace(/\s+t=["'][^"']*["']/g, "")} t="inlineStr"><is><t xml:space="preserve">${escaped}</t></is></c>`);
}

async function makeWorkbook(path: string, values: Record<string, string>, filename: string) {
  const zip = await loadTemplate(path);
  const sheet = zip.file("xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error("Excel 模板内容异常。");
  let xml = await sheet.async("string");
  Object.entries(values).forEach(([cell, value]) => { xml = updateCell(xml, cell, value); });
  zip.file("xl/worksheets/sheet1.xml", xml);
  return { filename, blob: await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) };
}

function download(file: { filename: string; blob: Blob }) {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement("a");
  link.href = url; link.download = file.filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Home() {
  const [tab, setTab] = useState<"dinner" | "liquor">("dinner");
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [restored, setRestored] = useState(false);
  const [dinner, setDinner] = useState<Dinner>({ date: today, time: "", place: "", contact: "", phone: "", activity: "商务宴请", budget: "", budgets: Object.fromEntries(budgetCategories.map((item) => [item.key, { quantity: "", amount: "" }])), guests: [emptyPerson()], hosts: [emptyPerson()] });
  const [liquor, setLiquor] = useState<Liquor>({ category: "红酒", name: "", specification: "", unit: "瓶", quantity: "", marketPrice: "", purchasePrice: "", purpose: "商务接待" });
  useEffect(() => { try { const saved = localStorage.getItem(storageKey); if (saved) { const data = JSON.parse(saved); if (data.dinner) setDinner(data.dinner); if (data.liquor) setLiquor(data.liquor); if (data.tab) setTab(data.tab); } } catch { /* ignore invalid old browser data */ } finally { setRestored(true); } }, []);
  useEffect(() => { if (restored) localStorage.setItem(storageKey, JSON.stringify({ dinner, liquor, tab })); }, [dinner, liquor, tab, restored]);
  const average = useMemo(() => {
    return calculateBudgetTotal(Object.values(dinner.budgets));
  }, [dinner]);
  const liquorTotal = useMemo(() => calculateTotal(liquor.quantity, liquor.purchasePrice), [liquor.quantity, liquor.purchasePrice]);

  const changeDinner = (key: keyof Dinner, value: string) => setDinner((old) => ({ ...old, [key]: value }));
  const changeBudget = (key: string, field: "quantity" | "amount", value: string) => setDinner((old) => ({ ...old, budgets: { ...old.budgets, [key]: { ...old.budgets[key], [field]: value } } }));
  const changePerson = (side: "guests" | "hosts", index: number, key: keyof Person, value: string) => setDinner((old) => ({ ...old, [side]: old[side].map((person, i) => i === index ? { ...person, [key]: value } : person) }));
  const addPerson = (side: "guests" | "hosts") => setDinner((old) => ({ ...old, [side]: [...old[side], emptyPerson()] }));
  const removePerson = (side: "guests" | "hosts", index: number) => setDinner((old) => ({ ...old, [side]: old[side].length === 1 ? old[side] : old[side].filter((_, i) => i !== index) }));

  async function generateDinner(event: FormEvent) {
    event.preventDefault(); setNotice("");
    const guests = dinner.guests.filter((person) => person.name.trim());
    const hosts = dinner.hosts.filter((person) => person.name.trim());
    if (!dinner.place || Number(average) <= 0 || !guests.length || !hosts.length) return setNotice("请填写地点、至少一项费用预算、对方人员和我方人员后再生成。");
    setWorking(true);
    try {
      const approvalGuestSlots = ["{{guest_1}}", "{{guest_2}}"];
      const approvalReplacements: Array<[string, string]> = [
        ["{{contact}}", [dinner.contact, dinner.phone].filter(Boolean).join(" ")], ["{{date}}", fileDate(dinner.date)], ["{{place}}", dinner.place],
        ["{{total}}", `${average}元`],
      ];
      const budgetRows = budgetCategories.map((item) => ({ templateLabel: item.templateLabel, ...dinner.budgets[item.key], averageBase: item.key === "酒水" ? dinner.budgets["商务宴请"].quantity : undefined }));
      const approval = await makeWord("/templates/business-entertainment-approval-v3.docx", approvalReplacements, "商务招待审批表.docx", budgetRows, (doc) => {
        fillParticipantParagraphs(doc, approvalGuestSlots, guests);
        fillParticipantParagraphs(doc, ["{{host_1}}", "{{host_2}}"], hosts);
        const unresolvedSlots = /\{\{(?:contact|date|place|total|guest_[12]|host_[12])\}\}/;
        if (unresolvedSlots.test(doc.documentElement.textContent ?? "")) {
          throw new Error("审批表模板未填充完整，请刷新网页后重试。");
        }
      });
      const guestSlots = ["付子钊 上海鑫驰石化 财务总监", "林  浩 上海鑫驰石化", "翁绪成 上海鑫驰石化", "陈  丹 上海鑫驰石化"];
      const hostSlots = ["岑德智 绿创投资公司总经理", "罗惟扬 绿创投资公司工作人员"];
      const guestCompany = guests[0].company || "对方单位";
      const hostCompany = hosts[0].company || "我方单位";
      const planReplacements: Array<[string, string]> = [
        ["与上海鑫驰石化一行餐叙方案", `与${guestCompany}一行餐叙方案`], ["2026年6月23日下午18：00", `${dinner.date.replace(/(\d{4})-(\d{2})-(\d{2})/, "$1年$2月$3日")}${dinner.time ? ` ${dinner.time}` : ""}`], ["北李妈妈菜凯丹广场店", dinner.place],
        ["（一）上海鑫驰石化（4位）", `（一）${guestCompany}（${guests.length}位）`], ["保税港区集团（2位）", `${hostCompany}（${hosts.length}位）`],
      ];
      const plan = await makeWord("/templates/dinner-plan.docx", planReplacements, "餐叙方案.docx", [], (doc) => { fillParticipantParagraphs(doc, guestSlots, guests, "保税港区集团（2位)"); fillParticipantParagraphs(doc, hostSlots, hosts); });
      download(approval); setTimeout(() => download(plan), 350); setNotice("已生成两份 Word 文件，下载将自动开始。");
    } catch (error) { setNotice(error instanceof Error ? error.message : "生成失败，请重试。"); }
    finally { setWorking(false); }
  }

  async function generateLiquor(event: FormEvent) {
    event.preventDefault(); setNotice("");
    if (!liquor.name || !liquor.quantity || !liquor.purchasePrice || !liquor.purpose) return setNotice("请填写品名、数量、采购单价和用途后再生成。");
    setWorking(true);
    try {
      const requisition = await makeWorkbook("/templates/liquor-requisition.xlsx", { B6: liquor.name, C6: liquor.unit, D6: liquor.quantity, E6: liquor.quantity, F6: money(liquor.purchasePrice), G6: liquorTotal, H6: liquor.purpose }, "酒水领用单.xlsx");
      const purchase = await makeWorkbook("/templates/liquor-purchase.xlsx", { B5: liquor.category, C5: liquor.name, D5: liquor.specification, E5: liquor.unit, F5: liquor.quantity, G5: money(liquor.marketPrice), H5: money(liquor.purchasePrice), I5: liquorTotal, J5: liquor.purpose }, "酒水采购申请单.xlsx");
      download(requisition); setTimeout(() => download(purchase), 350); setNotice("已生成两份 Excel 文件，领用人和发货人均保持空白。");
    } catch (error) { setNotice(error instanceof Error ? error.message : "生成失败，请重试。"); }
    finally { setWorking(false); }
  }

  function personRows(side: "guests" | "hosts", label: string) {
    return <section className="people-card"><div className="section-title"><div><span className="eyebrow">{label}</span><h2>{side === "guests" ? "对方参加人员" : "我方参加人员"}</h2></div><button type="button" className="text-button" onClick={() => addPerson(side)}>+ 增加人员</button></div>{dinner[side].map((person, index) => <div className="person-row" key={`${side}-${index}`}><span className="row-number">{index + 1}</span><input aria-label={`${label}姓名`} placeholder="姓名" value={person.name} onChange={(e) => changePerson(side, index, "name", e.target.value)} /><input aria-label={`${label}公司`} placeholder="公司" value={person.company} onChange={(e) => changePerson(side, index, "company", e.target.value)} /><input aria-label={`${label}职务`} placeholder="职务" value={person.title} onChange={(e) => changePerson(side, index, "title", e.target.value)} /><button type="button" aria-label="删除人员" className="remove" onClick={() => removePerson(side, index)}>×</button></div>)}</section>;
  }

  return <main><header><div className="brand"><span className="brand-mark">财</span><div><strong>财务资料填写</strong><small>固定模板 · 一键生成</small></div></div><div className="secure">仅在本机生成，不保存填写内容</div></header>
    <div className="hero"><p>报销资料</p><h1>把填写留给网页，把版式留给模板。</h1><span>按现有 Word 与 Excel 模板生成，可直接下载提交。</span></div>
    <nav aria-label="资料类型"><button className={tab === "dinner" ? "active" : ""} onClick={() => { setTab("dinner"); setNotice(""); }}>餐叙资料 <span>生成 2 份 Word</span></button><button className={tab === "liquor" ? "active" : ""} onClick={() => { setTab("liquor"); setNotice(""); }}>酒水资料 <span>生成 2 份 Excel</span></button></nav>
    {tab === "dinner" ? <form className="form-shell" onSubmit={generateDinner}><div className="form-head"><div><p className="eyebrow">餐叙信息</p><h2>填写接待与预算</h2></div><div className="output-note">自动保存在本浏览器 · 将生成 2 份 Word</div></div><div className="grid"><label>餐叙时间<input type="date" value={dinner.date} onChange={(e) => changeDinner("date", e.target.value)} required /></label><label>餐叙地点<input placeholder="例如：北李妈妈菜凯丹广场店" value={dinner.place} onChange={(e) => changeDinner("place", e.target.value)} required /></label><label>接待联络人<input placeholder="姓名" value={dinner.contact} onChange={(e) => changeDinner("contact", e.target.value)} /></label><label>联系方式<input placeholder="手机号码" value={dinner.phone} onChange={(e) => changeDinner("phone", e.target.value)} /></label></div>{personRows("guests", "对方")}{personRows("hosts", "我方")}<section className="budget-list"><div className="budget-list-head"><div><p className="eyebrow">费用预算</p><h2>逐项填写并自动汇总</h2></div><strong>合计 ¥ {average}</strong></div><div className="budget-table"><div className="budget-label">费用项目</div><div className="budget-label">人数/数量</div><div className="budget-label">费用预算（元）</div><div className="budget-label">人均/单价（元）</div>{budgetCategories.map((item) => { const line = dinner.budgets[item.key]; const base = item.key === "酒水" ? dinner.budgets["商务宴请"].quantity : line.quantity; const unitAmount = base && Number(base) ? money(String(Number(line.amount || 0) / Number(base))) : "—"; return <div className="budget-line" key={item.key}><strong>{item.key}{item.key === "酒水" && <small>人均按宴请人数</small>}</strong><input aria-label={`${item.key}人数或数量`} type="number" min="0" step="1" placeholder="0" value={line.quantity} onChange={(e) => changeBudget(item.key, "quantity", e.target.value)} /><input aria-label={`${item.key}费用预算`} type="number" min="0" step="0.01" placeholder="0.00" value={line.amount} onChange={(e) => changeBudget(item.key, "amount", e.target.value)} /><span>{unitAmount}</span></div>; })}</div></section><button className="generate" disabled={working}>{working ? "正在生成…" : "生成两份 Word 文件"}</button></form> : <form className="form-shell liquor-form" onSubmit={generateLiquor}><div className="form-head"><div><p className="eyebrow">酒水资料</p><h2>只填写模板指定行</h2></div><div className="output-note">领用申请单第 6 行 · 采购申请单第 5 行</div></div><div className="callout">领用人、发货人将保留空白，不需要填写。</div><div className="grid three"><label>申请品类<input value={liquor.category} onChange={(e) => setLiquor({ ...liquor, category: e.target.value })} /></label><label>酒水品名<input placeholder="例如：奔富 BIN128" value={liquor.name} onChange={(e) => setLiquor({ ...liquor, name: e.target.value })} required /></label><label>规格型号<input placeholder="例如：BIN128" value={liquor.specification} onChange={(e) => setLiquor({ ...liquor, specification: e.target.value })} /></label><label>单位<input value={liquor.unit} onChange={(e) => setLiquor({ ...liquor, unit: e.target.value })} /></label><label>数量<input type="number" min="1" step="1" value={liquor.quantity} onChange={(e) => setLiquor({ ...liquor, quantity: e.target.value })} required /></label><label>京东现价（元）<input type="number" min="0" step="0.01" value={liquor.marketPrice} onChange={(e) => setLiquor({ ...liquor, marketPrice: e.target.value })} /></label><label>采购单价（元）<input type="number" min="0" step="0.01" value={liquor.purchasePrice} onChange={(e) => setLiquor({ ...liquor, purchasePrice: e.target.value })} required /></label><label className="wide">购置/领用事由<input placeholder="例如：2026.05.27 北京商务接待" value={liquor.purpose} onChange={(e) => setLiquor({ ...liquor, purpose: e.target.value })} required /></label></div><div className="liquor-total"><span>合计金额</span><strong>¥ {liquorTotal}</strong></div><button className="generate" disabled={working}>{working ? "正在生成…" : "生成两份 Excel 文件"}</button></form>}
    {notice && <p className={`notice ${notice.startsWith("已") ? "success" : ""}`} role="status">{notice}</p>}<footer>模板版式保持不变 · 下载后即可作为报销资料使用</footer></main>;
}
