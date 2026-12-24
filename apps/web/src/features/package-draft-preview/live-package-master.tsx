'use client';

import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CommercialApiError } from '@/features/price-draft-preview/api';
import { PackageMasterWorkspace } from './package-master-workspace';
import type {
  CompositionKind,
  PackageRevisionDetailItem,
  PackageSaveResult,
} from './types';
import {
  createPackageDraft,
  fetchPackageAvailableTests,
  fetchPackageHistory,
  fetchPackages,
  formatPackageError,
  revisePackageDraft,
} from './api';

export interface LivePackageMasterProps {
  organizationName: string;
  revision: string;
  canManageOrg: boolean;
  canReadPrices: boolean;
  onAccessLoss?: () => void;
}

export function LivePackageMaster({
  organizationName,
  revision,
  canManageOrg,
  canReadPrices,
  onAccessLoss,
}: LivePackageMasterProps) {
  const client = useQueryClient();
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const pendingKey = useRef<{ fp: string; key: string } | null>(null);

  const testsQuery = useQuery({
    queryKey: ['package-drafts', revision, 'available-tests'],
    queryFn: ({ signal }) => fetchPackageAvailableTests(revision, signal),
    gcTime: 0,
  });
  const packagesQuery = useQuery({
    queryKey: ['package-drafts', revision, 'list'],
    queryFn: ({ signal }) => fetchPackages(revision, signal),
    gcTime: 0,
  });

  const packages = packagesQuery.data ?? [];
  const activeGroupId = selectedGroupId ?? packages[0]?.groupId ?? null;

  const historyQuery = useQuery({
    queryKey: ['package-drafts', revision, 'history', activeGroupId],
    enabled: activeGroupId != null,
    queryFn: ({ signal }) => fetchPackageHistory(revision, activeGroupId!, signal),
    gcTime: 0,
  });

  const anyError = testsQuery.error ?? packagesQuery.error ?? historyQuery.error;
  if (anyError instanceof CommercialApiError && [401, 423].includes(anyError.status)) {
    onAccessLoss?.();
  }

  const historyItems = useMemo<PackageRevisionDetailItem[]>(
    () =>
      (historyQuery.data?.items ?? []).map(r => ({
        revisionId: r.revisionId,
        groupId: r.groupId,
        kind: r.kind,
        code: r.code,
        name: r.name,
        description: r.description,
        active: r.active,
        revision: r.revision,
        reason: r.reason,
        createdAt: r.createdAt,
        components: r.components.map(c => ({
          testId: c.testId,
          testCode: c.testCode,
          testName: c.testName,
          departmentName: c.departmentName,
          definitionRevision: c.definitionRevision,
          clinicalRevision: c.clinicalRevision,
          parameterCount: c.parameterCount,
          specimenCount: c.specimenCount,
        })),
        proposedPrices: r.pricesVisible
          ? r.proposedPrices.map(p => ({
              priceRevisionId: p.priceRevisionId,
              listCode: p.listCode,
              listName: p.listName,
              branchId: p.branchId,
              categoryKind: p.categoryKind === 'CORPORATE' ? 'CORPORATE' : 'CUSTOMER',
              currency: p.currency,
              amount: p.amount,
              effectiveFrom: p.effectiveFrom,
              effectiveUntil: p.effectiveUntil,
            }))
          : [],
        overlapWarnings: r.overlapFindings.map(o => ({ testCode: o.testCode, issues: o.issues })),
      })),
    [historyQuery.data],
  );

  const handleSave = async (input: {
    groupId: string | null;
    kind: CompositionKind;
    code: string;
    name: string;
    description: string;
    reason: string;
    components: Array<{ definitionRevision: string }>;
    proposedAmount: string | null;
    proposedCurrency: string | null;
  }): Promise<PackageSaveResult> => {
    const defRevs = input.components.map(c => c.definitionRevision);
    const fp = JSON.stringify({ ...input, defRevs });
    if (pendingKey.current?.fp !== fp) {
      pendingKey.current = { fp, key: crypto.randomUUID() };
    }
    try {
      let saved;
      if (input.groupId === null) {
        saved = await createPackageDraft(revision, pendingKey.current.key, {
          kind: input.kind,
          code: input.code,
          name: input.name,
          description: input.description || null,
          reason: input.reason,
          definitionRevisions: defRevs,
        });
      } else {
        const target = packages.find(p => p.groupId === input.groupId);
        if (!target) return { ok: false, message: 'Package not found. Reload list.' };
        saved = await revisePackageDraft(revision, pendingKey.current.key, input.groupId, {
          expectedRevision: target.latestRevision,
          name: input.name,
          reason: input.reason,
          definitionRevisions: defRevs,
        });
      }
      pendingKey.current = null;
      setSelectedGroupId(saved.groupId);
      await client.invalidateQueries({ queryKey: ['package-drafts', revision] });
      const priceNote = input.proposedAmount
        ? ' Note: proposed draft prices are configured separately in Rate Master under price.manage.'
        : '';
      return {
        ok: true,
        message: `Saved ${input.kind.toLowerCase()} draft revision #${saved.revision}.${priceNote}`,
      };
    } catch (err) {
      if (err instanceof CommercialApiError && err.status === 409) {
        pendingKey.current = null;
      }
      return { ok: false, message: formatPackageError(err) };
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-3 text-xs">
        <span className="text-muted-foreground">
          {canReadPrices
            ? 'Showing linked draft prices (read-only) where present.'
            : 'Proposed draft prices are hidden. Separate price.read permission is required to view prices.'}
        </span>
        <button
          type="button"
          className="cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 font-semibold hover:bg-card"
          onClick={() => void client.invalidateQueries({ queryKey: ['package-drafts', revision] })}
        >
          Reload packages
        </button>
      </div>

      {anyError && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-red-50 px-3 py-2 text-sm text-destructive">
          {formatPackageError(anyError)}
        </p>
      )}

      {packagesQuery.isPending || testsQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">Loading Package and Profile Master…</p>
      ) : (
        <PackageMasterWorkspace
          organizationName={organizationName}
          canEdit={canManageOrg}
          availableTests={testsQuery.data ?? []}
          packages={packages.map(p => ({
            groupId: p.groupId,
            kind: p.kind,
            code: p.code,
            name: p.name ?? p.code,
            description: p.description,
            active: p.active,
            version: p.version,
            latestRevision: p.latestRevision,
            componentCount: p.componentCount,
            latestRevisionId: p.latestRevisionId ?? p.groupId,
          }))}
          history={historyItems}
          selectedGroupId={activeGroupId}
          onSelectGroup={setSelectedGroupId}
          onSavePackage={canManageOrg ? handleSave : undefined}
          heading="Package and Profile Master (draft)"
        />
      )}
    </div>
  );
}
