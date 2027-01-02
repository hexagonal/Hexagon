import Effects.Evidence
namespace Dep.Review

-- The maximum is taken over the formal input domain, after checking it.
-- This is the least constant upper bound for all permissible arguments.
theorem largest {n : Nat} (p : Port n) (c : Bool) :
    (p.effect.run p.admits → c) ↔
      ∀ x, Slots.le x p.admits → p.effect.run x → c := by
  exact ⟨fun h x ok y => h (monotone _ (codeAdd _) x _ ok y),
    fun h => h _ (fun _ => id)⟩

-- Relaying noop to a known runner. A direct call has the silent answer.
-- Under the abstract parameter contract run is measured at full permission.
theorem relay :
    own.effect.run zero = false ∧ own.effect.run own.admits = true ∧
    call (Table.sig runner) Table.off .bare ∧
    ¬ call (Table.sig runner) Table.capAll .bare ∧
    safeAt noDefs runner Table.off .bare := by
  exact ⟨rfl,rfl,by decide,by decide,certifiedSafe _ _ _ _ (by decide)⟩

def validateEvent : Inputs 2 := fun _ => single 1
def registerAt : Interface 2 := fun d =>
  if d == .failure then Table.sig Table.x d else Table.silent d
def oldRegister : Interface 2 := fun d =>
  if d == .failure then Table.legacy Table.x d else Table.silent d
theorem register :
    safeAt noDefs Table.x validateEvent .bare ∧
    call registerAt validateEvent .bare ∧
    ¬ call oldRegister validateEvent .bare ∧
    call oldRegister validateEvent .fail := by
  exact ⟨certifiedSafe _ _ _ _ (by decide),by decide,by decide,by decide⟩

-- An inferred outer arrow used directly and the same arrow in a result.
-- An unannotated wrapper can move where rounding takes place.
theorem throughWrapper :
    call (Table.sig Table.x) Table.right .bare ∧
    ¬ call (Table.legacy Table.x) Table.right .bare ∧
    call (Table.legacy Table.x) Table.right .bang := by decide

def lateOnly (k : Key) := decide (k = delayed)
theorem stage :
    (keyed fresh delayed first).read lateOnly = false ∧
    (keyed fresh delayed second).read lateOnly = true ∧
    (keyed fresh delayed anyOn).read lateOnly = true := by decide

-- Completed invariant arguments cannot be widened retroactively. An
-- intentionally chosen wider construction target is a different question.
def fromSecond : Port 0 := ⟨zero,encode (fun _ => second Slots.saveNoop)⟩
def fromBoth : Port 0 := ⟨zero,encode (fun _ => anyOn Slots.saveNoop)⟩
theorem branches :
    ¬ sharedOK fromSecond fromBoth ∧ under fromSecond fromBoth ∧
    sharedOK (merge fromSecond fromBoth) fromBoth := by
  rw [← comparison]; decide

-- go(n,f) = if n == 0 then f!() else go!(n-1, () => f!())
-- The static rule joins the two branches. The operational relation here
-- takes exactly one branch, unlike the review's sequence approximation.
def go : Recur.Group 1 1 := fun _ =>
  .seq (.invoke 0) (.call 0 (fun _ => .invoke 0))
def GoRun : Nat → (Bool → Prop) → Bool → Prop
  | 0,cb => cb
  | k+1,cb => GoRun k (fun a => cb a)
theorem goEffect (x : Env 1) : Recur.solve go 0 x = x 0 := by
  change (x 0 || (x 0 || false)) = x 0
  cases x 0 <;> rfl
theorem goResult (k : Nat) (cb : Bool → Prop) (o : Bool) : GoRun k cb o ↔ cb o := by
  induction k with
  | zero => rfl
  | succ _ ih => exact ih
theorem goSafe (k : Nat) (cb : Bool → Prop) (x : Env 1) (ok : ∀ o : Bool, cb o → o → x 0)
    (o : Bool) (r : GoRun k cb o) (acts : o) : Recur.solve go 0 x := by
  rw [goEffect]; exact ok o ((goResult _ _ _).mp r) acts

-- No rule gets to choose a recursive solution by reading a call mark.
-- If the body never mentions any action, the solution is silent, though
-- arbitrarily larger fixed points may exist.
def selfCall : Recur.Group 1 1 := fun _ => .call 0 fun _ => .invoke 0
theorem notFromMarks : Recur.step selfCall (fun _ _ => true) = (fun _ _ => true) ∧
    Recur.solve selfCall 0 allOn = false := by exact ⟨rfl,rfl⟩
-- The rejected bare broad-contract invocation has indistinguishable
-- published alternatives with opposite runtime behaviour.
theorem hiddenChoice :
    check .read (Table.sig Table.x) (Table.legacy Table.x) Table.capAll ∧
    check .read (Table.sig Table.y) (Table.legacy Table.x) Table.capAll ∧
    safeAt noDefs Table.x Table.right .bare ∧
    ¬ safeAt noDefs Table.y Table.right .bare :=
  ⟨by decide, by decide, certifiedSafe _ _ _ _ (by decide), secondLeak⟩

end Dep.Review
