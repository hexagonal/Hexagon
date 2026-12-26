import Matching.Lookup.Solver
import Matching.Lookup.Slots
import Foundations.Choices.Controllers
namespace Pending
open Visible Shape Authority Cuts AppendModel.Instances

-- All terms are after ordinary unification, at this generalisation cut.
-- The second list contains just the output slots of the outstanding use.
def links (subject slots : Types) : Rules :=
    (support slots).map (fun i => (support subject,i))

theorem linked (xs ys : Types) (p : Nat → Prop) :
    ExportCheck.closed p (links xs ys) ↔
      ((∀ i ∈ support xs, p i) → ∀ j ∈ support ys, p j) := by
  simp [ExportCheck.closed,links]
  grind

-- The rule follows a shared controller even through an arbitrary chain.
theorem protectedSlots (c : Cut) (inc : links xs ys ⊆ c.deps) (w : c.waits xs) :
    c.waits ys := by
  have close := (ExportCheck.closure (support c.seeds ++ []) c.deps).2.1
  have sub : ExportCheck.closed (· ∈ c.shared) (links xs ys) :=
    fun r m => close r (inc m)
  exact fun i m => (linked xs ys _).mp sub (fun _ v => w v) i m

theorem sharedUse (c : Cut) (inc : links xs ys ⊆ c.deps) (w : c.waits xs)
    (ok : respects c s u) :
    Sharing.agreeOn ys s u :=
  uniform (protectedSlots c inc w) ok

-- Sufficient reason for a semantic dependency: the eventual resolved
-- declaration returns one fixed list of slot types for each subject.
def describes (get : Types → Option Types) (xs ys : Types) (s : Sub) :=
    get (Sharing.normal s xs) = some (Sharing.normal s ys)

theorem agreesNormal (xs : Types) (s u : Sub) :
    Sharing.normal s xs = Sharing.normal u xs ↔ Sharing.agreeOn xs s u := by
  simp [Sharing.normal,Sharing.agreeOn,List.map_inj_left]

theorem determined {get : Types → Option Types} (a : describes get xs ys s) (b : describes get xs ys u) :
    ExportCheck.closed (fun i => s i = u i) (links xs ys) := by
  rw [linked]
  intro h
  have k := (agreesNormal ..).mpr ((rootsIff ..).mpr h)
  have d := Option.some.inj (a.symm.trans ((congrArg get k).trans b))
  exact (rootsIff ..).mp ((agreesNormal ..).mp d)

-- A fresh binding must keep the shared roots, including components,
-- but no unrelated function variable is frozen merely by being adjacent.
def report : Cut := ⟨[hole 0],false,Eligibility.fn (hole 2) (hole 1),[],
    links [hole 0] [hole 1]⟩

theorem reportWaits : report.waits [hole 1] := by
  apply protectedSlots report (xs := [hole 0]) (fun _ m => m)
  exact fun i m => (ExportCheck.closure (support report.seeds ++ []) report.deps).1 (List.mem_append_left _ m)

theorem noLeak (a : respects report s u) : s 1 = u 1 :=
    uniform reportWaits a (hole 1) List.mem_cons_self

theorem unrelated : ¬ report.waits [hole 2] := by
  intro w
  let t : Sub := replace 2 (atom 27)
  have ok : respects report hole t := by
    simp [respects,report,Cut.seeds,links,Sharing.agreeOn,support,fv,act,t,replace,ExportCheck.closed]
  have d : hole 2 = atom 27 := uniform w ok (hole 2) List.mem_cons_self
  contradiction

-- A generic view could return None : Option(a) without a in the
-- subject. It is wrong to assert functional determination for all views.
theorem independentOutput :
    ∃ s u : Sub, Sharing.agreeOn [hole 0] s u ∧
      ¬ Sharing.agreeOn [app (atom 40) (hole 1)] s u := by
  exact ⟨hole,replace 1 (atom 61),by simp [Sharing.agreeOn,act,replace],
    by simp [Sharing.agreeOn,act,replace]⟩

-- A conservative hold is needed only during the wait. It is a static
-- restriction for such views, not an inference about the runtime function.
theorem resolvedRelease :
    ¬ ({report with deps := []} : Cut).waits [hole 1] := by
  intro h
  have a := h (show 1 ∈ support [hole 1] by decide)
  simp [Cut.shared,Cut.seeds,held,report,support,fv,ExportCheck.close] at a
end Pending
