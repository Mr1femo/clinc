import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { formatSequence } from "./sequence-format";

@Injectable()
export class NumberingService {
  constructor(private readonly prisma: PrismaService) {}

  async next(
    organizationId: string,
    kind: string,
    prefix: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const year = new Date().getUTCFullYear();
    const row = await db.numberSequence.upsert({
      where: { organizationId_kind_year: { organizationId, kind, year } },
      create: { organizationId, kind, year, current: 1 },
      update: { current: { increment: 1 } },
    });
    return formatSequence(prefix, year, row.current);
  }
}
