const handleMergeStandaloneAdvancesByDate = async () => {
  if (clearingClaimExpenses) return;
  const standaloneRows = records.filter(
    (r) =>
      (Number(r.grossAmount) || 0) === 0 &&
      ((Number(r.fuelAmount) || 0) > 0 || (Number(r.extraExpenseAmount) || 0) > 0)
  );
  if (standaloneRows.length === 0) {
    alert('합칠 수 있는 별도 분리 대납 건(운임 0원)이 없습니다.');
    return;
  }

  // 같은 날짜의 실제 운행 일지(grossAmount > 0)가 있는 건만 대상
  const mergeableRows = standaloneRows.filter((sr) =>
    records.some((r) => r.date === sr.date && (Number(r.grossAmount) || 0) > 0)
  );
  if (mergeableRows.length === 0) {
    alert('같은 날짜에 매칭되는 운행 일지가 없습니다.');
    return;
  }

  if (
    !window.confirm(
      `별도 저장된 대납 건 ${mergeableRows.length}건을 같은 날짜의 운행 일지에 모두 합치고 빈 카드는 삭제할까요?`
    )
  ) {
    return;
  }

  setClearingClaimExpenses(true);
  try {
    // 같은 날짜 대표 운행 일지(첫 번째 grossAmount > 0)별로 합산 금액 집계
    const addByTargetId = new Map<string, { fuel: number; extra: number; memos: string[] }>();
    const deleteIds: string[] = [];

    for (const sr of mergeableRows) {
      const target = records.find(
        (r) => r.date === sr.date && (Number(r.grossAmount) || 0) > 0
      );
      if (!target) continue;
      const prev = addByTargetId.get(target.id) || { fuel: 0, extra: 0, memos: [] };
      prev.fuel += Number(sr.fuelAmount) || 0;
      prev.extra += Number(sr.extraExpenseAmount) || 0;
      const cleanMemo = String(sr.memo || '').replace(/^\[대납주유·분리\]\s*/, '').trim();
      if (cleanMemo) prev.memos.push(cleanMemo);
      addByTargetId.set(target.id, prev);
      deleteIds.push(sr.id);
    }

    for (const [targetId, add] of addByTargetId.entries()) {
      const orig = records.find((r) => r.id === targetId);
      if (!orig) continue;
      const nextFuel = (Number(orig.fuelAmount) || 0) + add.fuel;
      const nextExtra = (Number(orig.extraExpenseAmount) || 0) + add.extra;
      const nextClaim = (Number(orig.grossAmount) || 0) + nextFuel + nextExtra;
      const addedMemo = add.memos.length > 0 ? `[대납합산: ${add.memos.join(' + ')}]` : '';
      const nextMemo = [orig.memo || '', addedMemo].filter(Boolean).join(' ').trim();

      const { error } = await supabase
        .from('driving_records')
        .update({
          fuel_amount: nextFuel,
          extra_expense_amount: nextExtra,
          total_claim_amount: nextClaim,
          memo: nextMemo,
        })
        .eq('id', targetId);

      if (error) {
        alert(`일지 합산 업데이트 오류: ${error.message}`);
        return;
      }
    }

    if (deleteIds.length > 0) {
      const { error: delErr } = await supabase
        .from('driving_records')
        .delete()
        .in('id', deleteIds);
      if (delErr) {
        alert(`기존 분리 카드 삭제 오류: ${delErr.message}`);
        return;
      }
    }

    const deleteSet = new globalThis.Set(deleteIds);
    setRecords((prev) =>
      prev
        .filter((r) => !deleteSet.has(r.id))
        .map((r) => {
          const add = addByTargetId.get(r.id);
          if (!add) return r;
          const nextFuel = (Number(r.fuelAmount) || 0) + add.fuel;
          const nextExtra = (Number(r.extraExpenseAmount) || 0) + add.extra;
          const addedMemo = add.memos.length > 0 ? `[대납합산: ${add.memos.join(' + ')}]` : '';
          return {
            ...r,
            fuelAmount: nextFuel,
            extraExpenseAmount: nextExtra,
            totalClaimAmount: (Number(r.grossAmount) || 0) + nextFuel + nextExtra,
            memo: [r.memo || '', addedMemo].filter(Boolean).join(' ').trim(),
          };
        })
    );
    setSelectedClaimExpenseIds([]);
    alert(`총 ${deleteIds.length}건의 주유·대납비가 같은 날짜 운행 일지로 깔끔하게 합쳐졌습니다!`);
  } finally {
    setClearingClaimExpenses(false);
  }
};
