import type { Prisma } from "@prisma/client";

const documentCategories = ["Resmi Yazı", "Dilekçe", "Fatura/Belge", "Sözleşme", "Davet/Duyuru", "Bildirim", "Diğer"];

export async function createDefaultDocumentCategories(tx: Prisma.TransactionClient) {
  await tx.documentCategory.createMany({
    data: documentCategories.map((name) => ({ name })),
    skipDuplicates: true,
  });
}
