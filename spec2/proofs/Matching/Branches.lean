import Std
namespace Branches

-- A fixed path of unary constructors. "barrier" includes a user union.
inductive Layer where | opt | success | vec | seq | barrier
  deriving DecidableEq
inductive Leaf where | nat | int | dec | rat
  deriving DecidableEq
open Leaf Layer

def erased : Leaf → Leaf → Bool
 | nat, _ => true
 | int, nat => false
 | int, _ => true
 | dec, t => t == dec
 | rat, t => t == rat

-- Each layer may reuse the representation, or require exact equality.
def accept : List Layer → Leaf → Leaf → Bool
 | [], s, t => erased s t
 | barrier :: _, s, t => s == t
 | _ :: rest, s, t => accept rest s t

theorem layers (path : List Layer) (s t : Leaf) :
    accept path s t = (if barrier ∈ path then s == t else erased s t) := by
  induction path with
  | nil => simp [accept]
  | cons l _ h => cases l <;> simp [accept, h]

-- Choice with a fresh payload (None) and two settled payloads.
-- Existence of a filling for a fresh slot adds no further demand.
def fits (path : List Layer) (t : Leaf) :=
  (∃ x, accept path x t = true) ∧
  accept path nat t = true ∧ accept path int t = true

theorem fitsIff (path : List Layer) (t : Leaf) :
    fits path t ↔ barrier ∉ path ∧ t ≠ nat := by
  unfold fits
  simp only [layers]
  by_cases h : barrier ∈ path
  · cases t <;> simp [h]
  · simp only [ite_eq_right h]
    constructor
    · rintro ⟨_,_,i⟩
      exact ⟨h, fun e => by subst t; cases i⟩
    · intro p
      refine ⟨⟨nat, rfl⟩,rfl,?_⟩
      cases t <;> simp_all [erased]

theorem least (path : List Layer) (h : barrier ∉ path) :
    fits path int ∧ ∀ t, fits path t → accept path int t = true :=
  ⟨(fitsIff _ _).mpr ⟨h,by decide⟩,fun _ ht => ht.2.2⟩

theorem payment : fits [opt] int := (least _ (by decide)).1

theorem boxed (t : Leaf) : ¬fits [barrier] t := by simp [fitsIff]

theorem decimal (path : List Layer) : accept path dec rat = false := by
  rw [layers]
  split <;> rfl

-- A fresh result fixes no choice between two positions constrained by the same variable.
theorem linked (a b : Leaf) :
    (∃ x, x = a ∧ x = b) ↔ a = b := by simp
end Branches
