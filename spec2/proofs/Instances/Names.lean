import Std
namespace ConstraintStudy
namespace Names

-- After ordinary structural matching of implementation annotations.
-- A position here is a variable leaf, never an unreduced projection.
inductive Binder where
  | outer (i : Nat)
  | member (i : Nat)
  deriving DecidableEq, Repr
open Binder
abbrev Scope := Nat → Option Binder
abbrev Sites := List (Nat × Binder)
def agrees (s : Scope) (xs : Sites) :=
  ∀ x ∈ xs, s x.1 = some x.2
def legal (old s : Scope) (xs : Sites) :=
  agrees s xs ∧
  (∀ n b, old n = some b → s n = some b) ∧
  (∀ n b, old n = none → s n = some b → (n,b) ∈ xs ∧ ∃ i, b = member i) ∧
  (∀ n m i, s n = some (member i) → s m = some (member i) → n = m)

-- In scope names keep their identity. A new name needs an explicit
-- position, and is local to this implementation.
def read (old : Scope) (xs : Sites) (n : Nat) : Option Binder :=
  match old n with
  | some b => some b
  | none => xs.lookup n

theorem lookupAgrees (s : Scope) (xs : Sites) (h : agrees s xs) (n : Nat) :
    (xs.lookup n = none ∧ ∀ b, (n,b) ∉ xs) ∨ xs.lookup n = s n := by
  induction xs with
  | nil => simp
  | cons x xs ih =>
    rcases x with ⟨k,b⟩
    have now : s k = some b := h _ List.mem_cons_self
    by_cases e : n = k
    · subst k; simp [List.lookup,now]
    · simpa [List.lookup,e,show (n == k) = false from by simp [e]] using ih (fun y m => h _ (List.mem_cons_of_mem _ m))

theorem forced {old s xs} (h : legal old s xs) : read old xs = s := by
  funext n
  unfold read
  cases e : old n with
  | some b => exact (h.2.1 n b e).symm
  | none =>
    rcases lookupAgrees _ _ h.1 n with ⟨a,missing⟩|a
    · rw [a]
      cases se : s n with
      | none => rfl
      | some b => exact (missing b (h.2.2.1 _ _ e se).1).elim
    · exact a

theorem unique (a : legal old s xs) (b : legal old t xs) : s = t :=
  (forced a).symm.trans (forced b)

theorem order (p : xs.Perm ys) : legal old s xs ↔ legal old s ys := by
  simp only [legal,agrees,p.mem_iff]

theorem noCapture (a : legal old s xs) (e : old n = some (outer i)) :
    (n,member j) ∉ xs := by
  intro m
  have bad : some (outer i) = some (member j) :=
    (a.2.1 n _ e).symm.trans (a.1 _ m)
  cases bad

-- The implementation header gives no name to a variable not mentioned
-- there, even if a library source happens to use the same spelling.
theorem noLeak (a : legal old s xs) (e : old n = none)
    (h : ∀ b, (n,b) ∉ xs) : s n = none := by
  cases u : s n with
  | none => rfl
  | some b => exact (h b (a.2.2.1 _ _ e u).1).elim

def initial : Scope := fun n => if n = 1 then some (outer 0) else none
#guard read initial [(2,member 0),(2,member 0)] 2 == some (member 0)
#guard read initial [(2,member 0)] 1 == some (outer 0)
#guard read initial [] 2 == none
end Names
end ConstraintStudy
