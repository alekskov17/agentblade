import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateMessageDto } from '../common/dto/create-message.dto';
import { BranchesService } from '../branches/branches.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branchesService: BranchesService,
  ) {}

  list(branchId?: string) {
    return this.prisma.message.findMany({
      where: branchId ? { branchId } : undefined,
      orderBy: [{ branchId: 'asc' }, { seqNo: 'asc' }],
    });
  }

  async create(input: CreateMessageDto) {
    const branch = await this.branchesService.getOrThrow(input.branchId);

    const aggregate = await this.prisma.message.aggregate({
      where: { branchId: input.branchId },
      _max: { seqNo: true },
    });

    const nextSeqNo = (aggregate._max.seqNo ?? 0) + 1;
    const now = new Date();

    const message = await this.prisma.message.create({
      data: {
        branchId: input.branchId,
        runId: input.runId ?? null,
        role: input.role,
        kind: input.kind ?? 'message',
        contentText: input.contentText,
        seqNo: nextSeqNo,
        tokenCountEstimate: input.tokenCountEstimate ?? null,
        metadataJson: (input.metadataJson ?? {}) as Prisma.InputJsonValue,
      },
    });

    const memoryPatch = input.role === 'user'
      ? this.buildUserMemoryPatch(branch, input.contentText)
      : this.buildAssistantMemoryPatch(branch, input.contentText);

    await this.prisma.branch.update({
      where: { id: input.branchId },
      data: {
        messageCount: nextSeqNo,
        lastMessageAt: now,
        ...memoryPatch,
      },
    });

    return message;
  }

  async remove(id: string) {
    const message = await this.prisma.message.findUniqueOrThrow({
      where: { id },
      select: { id: true, branchId: true },
    });

    await this.prisma.message.delete({
      where: { id },
    });

    const aggregate = await this.prisma.message.aggregate({
      where: { branchId: message.branchId },
      _max: { seqNo: true },
    });

    await this.prisma.branch.update({
      where: { id: message.branchId },
      data: {
        messageCount: aggregate._max.seqNo ?? 0,
      },
    });

    return {
      ok: true,
      id,
    };
  }

  private compactText(value: string, maxLength: number) {
    return String(value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLength);
  }

  private buildUserMemoryPatch(
    branch: {
      workingMemoryGoal?: string | null;
      workingMemoryConstraintsJson?: unknown;
      workingMemoryFactsJson?: unknown;
      workingMemoryNotesJson?: unknown;
    },
    contentText: string,
  ): Prisma.BranchUpdateInput {
    const text = String(contentText || '').trim();
    const nextCurrentTask = this.compactText(text, 600);
    const extractedGoal = this.extractGoal(text);
    const currentConstraints = Array.isArray(branch.workingMemoryConstraintsJson)
      ? branch.workingMemoryConstraintsJson
      : [];
    const currentNotes = Array.isArray(branch.workingMemoryNotesJson)
      ? branch.workingMemoryNotesJson
      : [];
    const currentFacts = this.asRecord(branch.workingMemoryFactsJson);
    const currentClarifiedTerms = Array.isArray(currentFacts.clarifiedTerms)
      ? currentFacts.clarifiedTerms
      : [];

    const nextConstraints = this.mergeUniqueStrings(
      currentConstraints,
      this.extractConstraints(text),
      12,
    );
    const nextClarifiedTerms = this.mergeUniqueObjects(
      currentClarifiedTerms,
      this.extractClarifiedTerms(text),
      'term',
      20,
    );
    const nextNotes = this.mergeUniqueStrings(
      currentNotes,
      this.extractNotes(text),
      20,
    );

    return {
      workingMemoryCurrentTask: nextCurrentTask,
      ...(extractedGoal
        ? { workingMemoryGoal: extractedGoal }
        : !branch.workingMemoryGoal
          ? { workingMemoryGoal: this.compactText(text, 300) }
          : {}),
      workingMemoryConstraintsJson: nextConstraints as Prisma.InputJsonValue,
      workingMemoryNotesJson: nextNotes as Prisma.InputJsonValue,
      workingMemoryFactsJson: {
        ...currentFacts,
        clarifiedTerms: nextClarifiedTerms,
      } as Prisma.InputJsonValue,
    };
  }

  private buildAssistantMemoryPatch(
    branch: {
      shortTermSummary?: string | null;
      workingMemoryDecisionsJson?: unknown;
    },
    contentText: string,
  ): Prisma.BranchUpdateInput {
    const summary = this.compactText(contentText, 1200);
    const currentDecisions = Array.isArray(branch.workingMemoryDecisionsJson)
      ? branch.workingMemoryDecisionsJson
      : [];
    const nextDecisions = this.mergeUniqueStrings(
      currentDecisions,
      this.extractAssistantDecisions(contentText),
      20,
    );

    return {
      shortTermSummary: summary,
      workingMemoryDecisionsJson: nextDecisions as Prisma.InputJsonValue,
    };
  }

  private extractGoal(text: string) {
    const normalized = String(text || '').trim();
    if (!normalized) {
      return '';
    }

    const patterns = [
      /(?:цель|goal)\s*[:\-]\s*(.+)$/i,
      /(?:задача|task)\s*[:\-]\s*(.+)$/i,
      /(?:мне нужно|нужно|надо)\s+(.+)$/i,
      /(?:хочу|нужно сделать|сделай)\s+(.+)$/i,
    ];

    for (const pattern of patterns) {
      const match = normalized.match(pattern);
      if (match?.[1]) {
        return this.compactText(match[1], 300);
      }
    }

    return '';
  }

  private extractConstraints(text: string) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const matched = lines.filter((line) =>
      /(^|\s)(нельзя|не нужно|не использовать|без |только |обязательно |используй |use |must |do not |never )/i.test(line),
    );

    if (matched.length > 0) {
      return matched.map((item) => this.compactText(item, 240));
    }

    const inlineMatches = String(text || '').match(/(?:нельзя|только|обязательно|используй|use|must|never)[^.!\n]+/gi) || [];
    return inlineMatches.map((item) => this.compactText(item, 240));
  }

  private extractClarifiedTerms(text: string) {
    const items: Array<{ term: string; value: string }> = [];
    const patterns = [
      /([A-Za-zА-Яа-я0-9_.\- ]{2,40})\s*[:=]\s*([^\n]{2,180})/g,
      /под\s+["«]?([^"»]+)["»]?\s+имею в виду\s+([^.!\n]{2,180})/gi,
      /термин\s+["«]?([^"»]+)["»]?\s*[—\-:]\s*([^.!\n]{2,180})/gi,
    ];

    for (const pattern of patterns) {
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        const term = this.compactText(match[1], 80);
        const value = this.compactText(match[2], 180);
        if (term && value) {
          items.push({ term, value });
        }
      }
    }

    return items;
  }

  private extractNotes(text: string) {
    const normalized = this.compactText(text, 400);
    if (!normalized) {
      return [];
    }

    if (normalized.length <= 40) {
      return [];
    }

    return [normalized];
  }

  private extractAssistantDecisions(text: string) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*]\s*/, '').trim())
      .filter(Boolean);

    return lines
      .filter((line) => /(?:сделал|добавил|изменил|обновил|использовал|configured|added|updated|implemented)/i.test(line))
      .map((line) => this.compactText(line, 220))
      .slice(0, 8);
  }

  private mergeUniqueStrings(current: unknown[], incoming: string[], maxItems: number) {
    const normalized = [
      ...current.map((item) => this.compactText(String(item || ''), 240)),
      ...incoming.map((item) => this.compactText(item, 240)),
    ].filter(Boolean);

    return Array.from(new Set(normalized)).slice(-maxItems);
  }

  private mergeUniqueObjects(
    current: unknown[],
    incoming: Array<Record<string, unknown>>,
    key: string,
    maxItems: number,
  ) {
    const merged = [...current, ...incoming]
      .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      .map((item) => item as Record<string, unknown>);

    const byKey = new Map<string, Record<string, unknown>>();
    for (const item of merged) {
      const normalizedKey = this.compactText(String(item[key] || ''), 120).toLowerCase();
      if (!normalizedKey) {
        continue;
      }

      const normalizedItem = Object.fromEntries(
        Object.entries(item).map(([entryKey, entryValue]) => [entryKey, this.compactText(String(entryValue || ''), 180)]),
      );
      byKey.set(normalizedKey, normalizedItem);
    }

    return Array.from(byKey.values()).slice(-maxItems);
  }

  private asRecord(value: unknown) {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }
}
