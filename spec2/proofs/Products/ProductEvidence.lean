import Std

/- A shape is a partial map from labels to component types. No support
   bound is needed for the pointwise lemmas. The traversal model below
   uses a finite list in the order determined by the complete type. -/
namespace ProductEvidence

abbrev Row (T : Type) := Nat → Option T
variable {T : Type}

def put (r : Row T) (l : Nat) (x : Option T) : Row T :=
  fun i => if i = l then x else r i

def eligible (hasEq : T → Prop) (r : Row T) : Prop :=
  ∀ i t, r i = some t → hasEq t

theorem remove_after_add (r : Row T) (l : Nat) (absent : r l = none) (x : T) :
    put (put r l (some x)) l none = r := by
  funext i
  by_cases h : i = l
  · subst i
    simp [put, absent]
  · simp [put, h]

theorem extension (hasEq : T → Prop) (r : Row T) (l : Nat)
    (absent : r l = none) (x : T) :
    eligible hasEq (put r l (some x)) ↔ eligible hasEq r ∧ hasEq x := by
  constructor
  · intro h
    refine ⟨?_, h l x (by simp [put])⟩
    intro i t ht
    by_cases e : i = l
    · subst i
      simp [absent] at ht
    · exact h i t (by simpa [put, e] using ht)
  · rintro ⟨h, hx⟩ i t ht
    by_cases e : i = l
    · subst i
      simp [put] at ht
      exact ht ▸ hx
    · exact h i t (by simpa [put, e] using ht)

-- A homogeneous comparison needs the same complete shape and Eq there.
def comparable (hasEq : T → Prop) (p q : Row T) : Prop :=
  p = q ∧ eligible hasEq p

theorem sameData (hasEq : T → Prop) (r s : Row T) (l : Nat)
    (hr : r l = none) (hs : s l = none) (a b : T) :
    comparable hasEq (put (put r l (some a)) l none) (put (put s l (some b)) l none)
    ↔ r = s ∧ eligible hasEq r := by
  rw [remove_after_add r l hr, remove_after_add s l hs]
  rfl

-- The case where both arguments have a freshly added label.
theorem compareAdded (hasEq : T → Prop) (r s : Row T) (l : Nat)
    (hr : r l = none) (hs : s l = none) (x : T) :
    comparable hasEq (put r l (some x)) (put s l (some x))
    ↔ r = s ∧ eligible hasEq r ∧ hasEq x := by
  unfold comparable
  rw [extension hasEq r l hr]
  constructor
  · rintro ⟨eq, h⟩
    have e := congrArg (fun p => put p l none) eq
    change put (put r l (some x)) l none = put (put s l (some x)) l none at e
    rw [remove_after_add r l hr, remove_after_add s l hs] at e
    exact ⟨e, h⟩
  · rintro ⟨rfl, h⟩
    exact ⟨rfl, h⟩

-- Outcomes denote what would happen IF called. A list never forces a comparison.
inductive Outcome | agree | differ | fault | diverge deriving DecidableEq
open Outcome

def first : Outcome → Outcome → Outcome
  | agree, y => y
  | x, _ => x

def scan : List Outcome → Outcome
  | [] => agree
  | x :: xs => first x (scan xs)

theorem split (xs ys : List Outcome) :
    scan (xs ++ ys) = first (scan xs) (scan ys) := by
  induction xs with
  | nil => rfl
  | cons x xs ih => cases x <;> simp [scan, first, ih]

-- Cut at the insertion position. If the prefix settles the answer, stop.
theorem insertAtCut (before after : List Outcome) (x : Outcome) :
    scan (before ++ x :: after) = first (scan before) (first x (scan after)) := by
  rw [split]
  rfl

-- Even at a fixed shape and insertion position, the two whole outcomes
-- alone do not tell us whether the fault occurred before or after the cut.
theorem cannotFuse :
    ¬ ∃ combine : Outcome → Outcome → Outcome, ∀ a z x,
      combine (scan [a, z]) x = scan [a, x, z] := by
  rintro ⟨combine, h⟩
  have l : combine fault differ = fault := h fault agree differ
  have r : combine fault differ = differ := h agree fault differ
  exact (by decide : fault ≠ differ) (l.symm.trans r)

end ProductEvidence
