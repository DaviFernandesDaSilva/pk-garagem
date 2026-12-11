// Gera o PDF da ordem de serviço no modelo do documento do Writer que a
// oficina usa hoje: preto e branco, sem cores nem enfeites, nesta ordem —
// cabeçalho da oficina, ORDEM DE SERVIÇO com número e data, dados do
// cliente, Produtos (com Total Produtos), Mão de Obra, Total geral e
// assinaturas. Os dados do cabeçalho vêm das configurações da oficina.

import { jsPDF } from "jspdf";
import type { ApiResponse } from "./api";
import type { api } from "./api";

type Order = ApiResponse<typeof api, "listOrders">["orders"][number];
type OrderItem = ApiResponse<typeof api, "getOrder">["items"][number];
type LaborItem = ApiResponse<typeof api, "getOrder">["laborItems"][number];
type Client = ApiResponse<typeof api, "listClients">["clients"][number];
type Vehicle = ApiResponse<typeof api, "listVehicles">["vehicles"][number];
type Settings = ApiResponse<typeof api, "getSettings">["settings"];
type Report = ApiResponse<typeof api, "getReport">;

function brl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function fmtDate(s: string): string {
  const [y = "", m = "", d = ""] = s.split("-");
  return `${d}/${m}/${y}`;
}

function padNum(n: number): string {
  return String(n).padStart(3, "0");
}

/** Desconto em pontos-base -> rótulo: 1000 -> "10%", 750 -> "7,5%". */
function fmtPercent(bp: number): string {
  return `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

type PdfArgs = {
  order: Order;
  items: OrderItem[];
  laborItems: LaborItem[];
  client?: Client;
  vehicle?: Vehicle;
  settings: Settings;
};

// Carrega a logo salva nas configurações (URL do blob) e devolve a imagem
// pronta pra embutir no PDF: data URL em PNG (normaliza PNG/JPG/WebP) e o
// tamanho natural em pixels, pra manter a proporção ao desenhar. Se a
// leitura falhar por qualquer motivo, devolve null e o PDF sai só com o
// nome da oficina em texto, como era antes — a logo nunca pode quebrar a
// geração do documento.
type LogoImage = { dataUrl: string; width: number; height: number };

async function loadLogoImage(url: string | null): Promise<LogoImage | null> {
  if (!url) return null;
  const drawToPng = async (src: string): Promise<LogoImage | null> => {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Não foi possível ler a logo."));
      el.src = src;
    });
    if (img.naturalWidth === 0 || img.naturalHeight === 0) return null;
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return null;
    ctx2d.drawImage(img, 0, 0);
    return {
      dataUrl: canvas.toDataURL("image/png"),
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  };
  try {
    // Caminho principal: baixa os bytes da logo e desenha a partir de um
    // object URL (mesma origem, sem problema de canvas "tainted").
    const res = await fetch(url);
    if (!res.ok) throw new Error("logo");
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      return await drawToPng(objectUrl);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    try {
      return await drawToPng(url);
    } catch {
      return null;
    }
  }
}

// Desenha a logo centralizada no topo da página (altura máxima 18mm,
// largura máxima 70mm, proporção mantida) e devolve o novo y, já abaixo
// da imagem. Sem logo, devolve o y sem mexer.
function drawLogoHeader(
  doc: jsPDF,
  logo: LogoImage | null,
  pageW: number,
  y: number,
): number {
  if (!logo) return y;
  const maxH = 18;
  const maxW = 70;
  let h = maxH;
  let w = (logo.width / logo.height) * h;
  if (w > maxW) {
    h = h * (maxW / w);
    w = maxW;
  }
  doc.addImage(logo.dataUrl, "PNG", (pageW - w) / 2, y - 8, w, h);
  return y + h + 3;
}

// Limpa um texto pra virar parte de nome de arquivo: espaços viram hífen e
// saem os caracteres que não podem ir em nome de arquivo (/ \ : * ? " < > |).
function fileNamePart(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
}

// Nome do arquivo PDF da ordem: Ordem-001-Jhonatan-Saveiro.pdf (número,
// nome do cliente e carro). Sem carro cadastrado, fica Ordem-001-Nome.pdf.
export function orderPdfFileName(args: PdfArgs): string {
  const clientName = fileNamePart(args.client?.name ?? args.order.clientName);
  const carName = fileNamePart(
    args.vehicle?.description ?? (args.order.vehicleLabel.split("·")[0] ?? ""),
  );
  const parts = [
    `Ordem-${padNum(args.order.number)}`,
    clientName,
    carName,
  ].filter(Boolean);
  return `${parts.join("-")}.pdf`;
}

export async function buildOrderPdf(args: PdfArgs): Promise<jsPDF> {
  const { order, items, laborItems, client, vehicle, settings } = args;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = 210;
  const margin = 15;
  const contentW = pageW - margin * 2;
  const right = pageW - margin;
  const valueColW = 38;
  const descColW = contentW - valueColW;
  let y = 18;

  // Documento inteiro em preto e branco, como o modelo do Writer.
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  const checkPage = (needed: number) => {
    if (y + needed > 282) {
      doc.addPage();
      doc.setTextColor(0, 0, 0);
      doc.setDrawColor(0, 0, 0);
      y = 16;
    }
  };

  // ---------- Cabeçalho ----------
  // Logo da oficina (quando cadastrada nas configurações) acima do nome.
  const logo = await loadLogoImage(settings.logoUrl);
  y = drawLogoHeader(doc, logo, pageW, y);
  doc.setFont("helvetica", "bolditalic");
  doc.setFontSize(22);
  doc.text(settings.shopName.toUpperCase(), pageW / 2, y, { align: "center" });
  y += 7.5;
  doc.setFontSize(11.5);
  const ownerLine = [settings.ownerName, settings.phone]
    .filter(Boolean)
    .join(" – ");
  if (ownerLine) doc.text(ownerLine, pageW / 2, y, { align: "center" });
  y += 5.5;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(11);
  const addressParts = [settings.city, settings.address].filter(Boolean).join(", ");
  const addressLine = settings.cep
    ? `${addressParts} - CEP ${settings.cep}`
    : addressParts;
  if (addressLine) doc.text(addressLine, pageW / 2, y, { align: "center" });
  y += 11;

  // ---------- Título ----------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(`ORDEM DE SERVIÇO Nº ${padNum(order.number)}`, pageW / 2, y, {
    align: "center",
  });
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Data: ${fmtDate(order.serviceDate)}`, right, y, { align: "right" });
  y += 3.5;

  // ---------- Dados do cliente ----------
  const vehicleText = vehicle
    ? `${vehicle.description}${vehicle.year ? ` · Ano ${vehicle.year}` : ""}${vehicle.plate ? ` · Placa ${vehicle.plate}` : ""}`
    : order.vehicleLabel;
  const fieldRows: [string, string][] = [
    ["Cliente", client?.name ?? order.clientName],
    ["Endereço", client?.address ?? ""],
    ["Telefone", client?.phone ?? ""],
    ["Veiculo/Equipamento", vehicleText],
  ];
  const labelColW = 42;
  doc.setFontSize(11);
  doc.setLineWidth(0.25);
  for (const [label, value] of fieldRows) {
    const lines = doc.splitTextToSize(
      value,
      contentW - labelColW - 4,
    ) as string[];
    const h = Math.max(7.5, lines.length * 4.8 + 2.7);
    checkPage(h);
    doc.rect(margin, y, contentW, h);
    doc.line(margin + labelColW, y, margin + labelColW, y + h);
    doc.setFont("helvetica", "normal");
    doc.text(label, margin + labelColW / 2, y + h / 2 + 1.9, {
      align: "center",
    });
    lines.forEach((ln, i) => doc.text(ln, margin + labelColW + 2, y + 5.2 + i * 4.8));
    y += h;
  }

  // Linha separadora (a linha longa do modelo)
  y += 6;
  checkPage(10);
  doc.setLineWidth(0.5);
  doc.line(margin, y, right, y);
  doc.setLineWidth(0.25);
  y += 9;

  // ---------- Tabelas de valores ----------
  const drawValueRow = (
    desc: string,
    value: string,
    opts: { bold?: boolean; centerLabel?: boolean } = {},
  ) => {
    doc.setFont("helvetica", opts.bold ? "bold" : "normal");
    doc.setFontSize(11);
    const lines = doc.splitTextToSize(desc, descColW - 4) as string[];
    const h = Math.max(7.5, lines.length * 4.8 + 2.7);
    checkPage(h);
    doc.rect(margin, y, contentW, h);
    doc.line(right - valueColW, y, right - valueColW, y + h);
    if (opts.centerLabel) {
      lines.forEach((ln, i) =>
        doc.text(ln, margin + descColW / 2, y + 5.2 + i * 4.8, {
          align: "center",
        }),
      );
    } else {
      lines.forEach((ln, i) => doc.text(ln, margin + 2, y + 5.2 + i * 4.8));
    }
    doc.text(value, right - 2, y + h / 2 + 1.9, { align: "right" });
    y += h;
  };

  const sectionTitle = (title: string) => {
    checkPage(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.text(title, margin, y);
    y += 3;
  };

  // ---------- Produtos ----------
  sectionTitle("Produtos:");
  if (items.length === 0) {
    drawValueRow("", "");
  } else {
    for (const it of items) {
      const base =
        it.qty > 1 ? `${it.description} (${it.qty}x)` : it.description;
      // Peça fornecida pelo cliente: listada e identificada, mas sem
      // valor na coluna — ela não entra no Total Produtos nem no Total.
      if (it.providedByClient) {
        drawValueRow(`${base} (fornecido pelo cliente)`, "—");
      } else {
        drawValueRow(base, brl(it.qty * it.unitPriceCents));
      }
    }
  }
  drawValueRow("Total Produtos", brl(order.itemsGrossCents), {
    bold: true,
    centerLabel: true,
  });
  // Desconto nas peças (%): só aparece quando há desconto. O valor já
  // exclui as peças fornecidas pelo cliente (fora do Total Produtos).
  if (order.partsDiscountBp > 0) {
    drawValueRow(
      `Desconto nas peças (${fmtPercent(order.partsDiscountBp)})`,
      `-${brl(order.partsDiscountCents)}`,
    );
    drawValueRow("Produtos com desconto", brl(order.itemsCents), {
      bold: true,
      centerLabel: true,
    });
  }
  y += 7;

  // ---------- Mão de obra ----------
  sectionTitle("Mão de Obra:");
  for (const it of laborItems) {
    drawValueRow(it.description, brl(it.unitPriceCents));
  }
  y += 5;

  // ---------- Total geral ----------
  // Com desconto no total (% sobre peças com desconto + mão de obra),
  // mostra o subtotal e a linha do desconto antes do Total final.
  checkPage(10);
  if (order.totalDiscountBp > 0) {
    drawValueRow("Subtotal", brl(order.subtotalCents), {
      bold: true,
      centerLabel: true,
    });
    drawValueRow(
      `Desconto (${fmtPercent(order.totalDiscountBp)})`,
      `-${brl(order.totalDiscountCents)}`,
    );
  }
  drawValueRow("Total", brl(order.totalCents), {
    bold: true,
    centerLabel: true,
  });
  y += 6;

  // ---------- Observações ----------
  if (order.notes) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    const noteLines = doc.splitTextToSize(
      `Observações: ${order.notes}`,
      contentW,
    ) as string[];
    checkPage(noteLines.length * 5 + 2);
    noteLines.forEach((ln) => {
      doc.text(ln, margin, y);
      y += 5;
    });
    y += 2;
  }

  // ---------- Assinaturas ----------
  y += 16;
  checkPage(18);
  const colW = (contentW - 20) / 2;
  doc.setLineWidth(0.3);
  doc.line(margin, y, margin + colW, y);
  doc.line(right - colW, y, right, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.text(client?.name ?? "Cliente", margin + colW / 2, y + 6, {
    align: "center",
  });
  doc.text(settings.shopName.toUpperCase(), right - colW / 2, y + 6, {
    align: "center",
  });

  return doc;
}

export async function downloadOrderPdf(args: PdfArgs): Promise<void> {
  const doc = await buildOrderPdf(args);
  doc.save(orderPdfFileName(args));
}

// ---------- Relatório do período ----------
// Mesmo modelo do documento da ordem: preto e branco, sem cores —
// cabeçalho da oficina, título, período, totais (mão de obra, peças e
// total movimentado), movimento por dia, totais por cliente e a lista
// das ordens do período. O arquivo gerado serve pra salvar e imprimir.

export function reportPdfFileName(report: Report): string {
  return `Relatorio-${report.start}-a-${report.end}.pdf`;
}

export async function buildReportPdf(args: {
  report: Report;
  settings: Settings;
}): Promise<jsPDF> {
  const { report, settings } = args;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = 210;
  const margin = 15;
  const contentW = pageW - margin * 2;
  const right = pageW - margin;
  const valueColW = 38;
  const descColW = contentW - valueColW;
  let y = 18;

  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  const checkPage = (needed: number) => {
    if (y + needed > 282) {
      doc.addPage();
      doc.setTextColor(0, 0, 0);
      doc.setDrawColor(0, 0, 0);
      y = 16;
    }
  };

  // ---------- Cabeçalho (igual ao da ordem) ----------
  const logo = await loadLogoImage(settings.logoUrl);
  y = drawLogoHeader(doc, logo, pageW, y);
  doc.setFont("helvetica", "bolditalic");
  doc.setFontSize(22);
  doc.text(settings.shopName.toUpperCase(), pageW / 2, y, { align: "center" });
  y += 7.5;
  doc.setFontSize(11.5);
  const ownerLine = [settings.ownerName, settings.phone]
    .filter(Boolean)
    .join(" – ");
  if (ownerLine) doc.text(ownerLine, pageW / 2, y, { align: "center" });
  y += 5.5;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(11);
  const addressParts = [settings.city, settings.address].filter(Boolean).join(", ");
  const addressLine = settings.cep
    ? `${addressParts} - CEP ${settings.cep}`
    : addressParts;
  if (addressLine) doc.text(addressLine, pageW / 2, y, { align: "center" });
  y += 11;

  // ---------- Título e período ----------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("RELATÓRIO DO PERÍODO", pageW / 2, y, { align: "center" });
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(
    `De ${fmtDate(report.start)} a ${fmtDate(report.end)}`,
    pageW / 2,
    y,
    { align: "center" },
  );
  y += 3.5;

  doc.setLineWidth(0.5);
  doc.line(margin, y, right, y);
  doc.setLineWidth(0.25);
  y += 9;

  const drawValueRow = (
    desc: string,
    value: string,
    opts: { bold?: boolean } = {},
  ) => {
    doc.setFont("helvetica", opts.bold ? "bold" : "normal");
    doc.setFontSize(11);
    const lines = doc.splitTextToSize(desc, descColW - 4) as string[];
    const h = Math.max(7.5, lines.length * 4.8 + 2.7);
    checkPage(h);
    doc.rect(margin, y, contentW, h);
    doc.line(right - valueColW, y, right - valueColW, y + h);
    lines.forEach((ln, i) => doc.text(ln, margin + 2, y + 5.2 + i * 4.8));
    doc.text(value, right - 2, y + h / 2 + 1.9, { align: "right" });
    y += h;
  };

  const sectionTitle = (title: string) => {
    checkPage(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.text(title, margin, y);
    y += 3;
  };

  // ---------- Totais ----------
  sectionTitle("Totais:");
  drawValueRow("Mão de obra (ganho da oficina)", brl(report.laborCents));
  drawValueRow("Peças (repassadas ao cliente)", brl(report.itemsCents));
  drawValueRow("Total movimentado", brl(report.totalCents), { bold: true });
  drawValueRow(
    "Ordens no período",
    `${report.orderCount} (${report.doneCount} concluídas · ${report.openCount} abertas)`,
  );
  y += 7;

  // ---------- Por dia ----------
  const daysWithValue = report.daily.filter((d) => d.totalCents > 0);
  if (daysWithValue.length > 0) {
    sectionTitle("Por dia:");
    for (const d of daysWithValue) {
      drawValueRow(fmtDate(d.date), brl(d.totalCents));
    }
    y += 7;
  }

  // ---------- Por cliente ----------
  if (report.byClient.length > 0) {
    sectionTitle("Por cliente:");
    for (const c of report.byClient) {
      const suffix = c.orderCount === 1 ? "1 serviço" : `${c.orderCount} serviços`;
      drawValueRow(`${c.clientName} (${suffix})`, brl(c.totalCents));
    }
    y += 7;
  }

  // ---------- Ordens do período ----------
  if (report.orders.length > 0) {
    sectionTitle("Ordens do período:");
    for (const o of report.orders) {
      const car = o.vehicleLabel ? ` · ${o.vehicleLabel}` : "";
      drawValueRow(
        `Nº ${padNum(o.number)} · ${fmtDate(o.serviceDate)} · ${o.clientName}${car}`,
        brl(o.totalCents),
      );
    }
  }

  return doc;
}

export async function downloadReportPdf(args: {
  report: Report;
  settings: Settings;
}): Promise<void> {
  const doc = await buildReportPdf(args);
  doc.save(reportPdfFileName(args.report));
}

export type ShareResult = "shared" | "cancelled" | "unsupported";

/**
 * Compartilha o arquivo PDF da ordem JUNTO com a mensagem pronta (`text`)
 * pela folha de compartilhamento do aparelho: a pessoa escolhe o WhatsApp
 * e o contato e os dois vão de uma vez, sem baixar o arquivo antes.
 * Tenta compartilhar MESMO quando `navigator.canShare` diz que arquivos não
 * são suportados: em vários navegadores embutidos a checagem responde "não"
 * mas o compartilhamento funciona. Só retorna "unsupported" quando não há
 * `navigator.share` ou a tentativa de compartilhar falha de verdade — aí a
 * tela cai pro plano B (baixar o PDF e abrir a conversa no WhatsApp com a
 * mesma mensagem pronta).
 */
export async function shareOrderPdf(
  args: PdfArgs,
  text: string,
): Promise<ShareResult> {
  const doc = await buildOrderPdf(args);
  const blob = doc.output("blob");
  const file = new File([blob], orderPdfFileName(args), {
    type: "application/pdf",
  });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
  };
  if (typeof nav.share !== "function") return "unsupported";
  try {
    await nav.share({
      files: [file],
      text,
      title: `Ordem de serviço nº ${padNum(args.order.number)}`,
    });
    return "shared";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      return "cancelled";
    }
    return "unsupported";
  }
}

/**
 * Compartilha SÓ o arquivo PDF da ordem (sem texto) pela folha de
 * compartilhamento padrão do aparelho: a pessoa escolhe qualquer aplicativo
 * (WhatsApp, e-mail, Drive, etc.). Retorna "unsupported" quando o aparelho
 * não tem compartilhamento de arquivos — aí a tela baixa o PDF e avisa.
 */
export async function shareOrderPdfFile(args: PdfArgs): Promise<ShareResult> {
  const doc = await buildOrderPdf(args);
  const blob = doc.output("blob");
  const file = new File([blob], orderPdfFileName(args), {
    type: "application/pdf",
  });
  if (typeof navigator.share !== "function") return "unsupported";
  try {
    await navigator.share({
      files: [file],
      title: `Ordem de serviço nº ${padNum(args.order.number)}`,
    });
    return "shared";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      return "cancelled";
    }
    return "unsupported";
  }
}
