import Tuples.Append.Mark
import Tuples.Append.Choices
namespace Cuts.Read
open Visible Shape Authority Authority.Fields AppendModel AppendModel.Net Eligibility

-- From the call apply(f,x) with f : a -> b and x : a.
-- The inline lambda has no intermediate binding at which to generalise.
theorem inlineCall (r v x y : Shape) :
    (∃ a b, fn r v = fn a b ∧ a = x ∧ b = y) ↔ r = x ∧ v = y := by
  simp [fn]

-- Slots 0 and 1 are the whole receiver and its field, respectively.
-- The choice and its result move together. Slot 2 is independent.
def readCut (computed : Bool) (env : Types := []) : Cut :=
  ⟨env,computed,fn (hole 0) (hole 1),[],[([0],1)]⟩

theorem getBoth (s u : Sub) (lookup : Shape → String → Option Shape) (k : String)
    (a : reads lookup k 0 1 s) (b : reads lookup k 0 1 u)
    (h : Sharing.agreeOn (readCut true).seeds s u) :
    s 0 = u 0 ∧ s 1 = u 1 := by
  have ok : respects (readCut true) s u := ⟨h,fieldRule a b⟩
  have e : s 0 = u 0 := uniform (computedDomain ..) ok (hole 0) (by simp)
  exact ⟨e,Option.some.inj (a.symm.trans ((congrArg (fun t => lookup t k) e).trans b))⟩

-- With a completely different payload at a second use both terms must
-- still have the requested type. This proves that a fresh field variable
-- with no retained connection to its receiver would be incorrect.
theorem cannotSplit (lookup : Shape → String → Option Shape) (k : String)
    (a : reads lookup k 0 1 s) (b : reads lookup k 0 1 u)
    (h : Sharing.agreeOn (readCut true).seeds s u)
    (left : s 1 = atom 10) (right : u 1 = atom 11) : False := by
  have e := (getBoth s u lookup k a b h).2
  rw [left,right] at e
  contradiction

-- Fallback runs only at the responsible boundary. 'later' consists of
-- family facts on the ONE shared receiver when waiting is permitted.
-- Otherwise a caller must satisfy the interpretation chosen at the binding.
def acceptedFor (c : Cut) (need : Types) (now later : List Family) :=
  if c.canWait need then Choices.combined now later else Choices.permits now later

theorem sharedFamily (c : Cut) (w : c.waits need) (now later : List Family) :
    acceptedFor c need now later ↔
      ∃ f, (now ++ later = [] → f = .row) ∧ ∀ x ∈ now ++ later, x = f := by
  simp only [acceptedFor,(test ..).mpr w,ite_true,Choices.combined,selects]

theorem oneFamily (c : Cut) (now later : List Family)
    (h : acceptedFor c need now later) (a b : Family) (l : a ∈ later) (r : b ∈ later) :
    a = b := by
  unfold acceptedFor at h
  split at h
  · obtain ⟨f,h⟩ := h
    have e := ((selects _ _).mp h).2
    exact (e a (List.mem_append_right _ l)).trans (e b (List.mem_append_right _ r)).symm
  · obtain ⟨f,_,e⟩ := h
    exact (e a l).trans (e b r).symm

-- A known nominal receiver in the original call, a shared receiver
-- in a computed binding and a fresh receiver at a finished binding.
theorem three (n : Nat) :
    acceptedFor (readCut false) [hole 0] [.nominal n] [] ∧
    acceptedFor (readCut true) [hole 0] [] [.nominal n] ∧
    ¬ acceptedFor (readCut false) [hole 0] [] [.nominal n] := by
  have yes : (readCut true).canWait [hole 0] = true := (test ..).mpr (computedDomain ..)
  have no : (readCut false).canWait [hole 0] = false := by
    apply Bool.eq_false_iff.mpr
    rw [Ne,exactTest]
    intro h
    have e : respects (readCut false) (fun _ => atom 10) (fun _ => atom 11) := by
      simp [respects,readCut,Cut.seeds,Sharing.agreeOn,ExportCheck.closed]
    have eq : atom 10 = atom 11 := h _ _ e (hole 0) (by simp)
    contradiction
  simp [acceptedFor,no,yes,Choices.combined,Choices.permits,selection]

-- A field of a captured parameter stays shared even at a finished binding.
#guard (readCut false [hole 0]).canWait [hole 0,hole 1]
#guard (readCut true).canWait [hole 0,hole 1]
#guard !(readCut false).canWait [hole 0]
#guard !(readCut true).canWait [hole 0,hole 2]
#guard !(readCut false [hole 1]).canWait [hole 0]
-- A cycle alone cannot confer authority to wait.
#guard !Cut.canWait ⟨[],false,hole 1,[],[([0],1),([1],0)]⟩ [hole 0]

-- early: t is shared. In the retained result prefix (receiver, ...tail)
-- the receiver is positive. No forward edge through an unresolved append.
def early : Cut :=
  ⟨[hole 0],true,hole 3,[Mark.mark (app (hole 1) (hole 2))],[([1],3)]⟩
#guard early.canWait [hole 0]
#guard !early.canWait [hole 1]
#guard !early.canWait [hole 3]
-- With an earlier singleton pattern the same field is on the captured
-- first component, after the append has been discharged.
def earlier : Cut := ⟨[Append.pack [hole 1]],true,hole 3,[],[([1],3)]⟩
#guard earlier.canWait [hole 1,hole 3]
#guard !solved [(hole 0,Append.pack [atom 11]),(hole 1,atom 12)] early.pending
#guard solved [(hole 0,Append.pack [atom 11]),(hole 1,atom 11)] early.pending
end Cuts.Read
