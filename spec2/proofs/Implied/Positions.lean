import Implied.Spines
namespace ConstraintStudy
namespace Positions
open Recipe Ty Fixed Examples

-- A finite table of established request positions. Each lookup carries
-- its original owner obligation, even when the answer is already fixed.
abbrev Slots := Nat → Ty → Option Ty
def valid (d : Table) (s : Env) (b : Slots) : Prop :=
  ∀ p a t, b p a = some t → run d s t = project d p (run d s a)

-- At a descendant request, reuse its position BEFORE reducing further.
def child (d : Table) (b : Slots) (p : Nat) (a : Ty) : Ty :=
  match b p a with
  | some t => t
  | none =>
    match a with
    | node k l r =>
      match d p k with
      | none => ask p (node k l r)
      | some f => fill l r (fun q => child d b q l) (fun q => child d b q r) f
    | t => ask p t

-- The defining request itself must be checked. Bypass its slot exactly once.
def check (d : Table) (b : Slots) (p : Nat) : Ty → Ty
  | node k l r =>
    match d p k with
    | none => ask p (node k l r)
    | some f => fill l r (fun q => child d b q l) (fun q => child d b q r) f
  | t => ask p t

theorem one (d : Table) (b : Slots) (p : Nat) (a : Ty) :
    child d b p a = (b p a).getD (check d b p a) := by
  rw [child.eq_def]
  cases b p a <;> cases a <;> rfl

theorem step (d : Table) (s : Env) (b : Slots) (p : Nat) (a : Ty)
    (ih : ∀ u, sizeOf u < sizeOf a → ∀ q, run d s (child d b q u) = project d q (run d s u)) :
    run d s (check d b p a) = project d p (run d s a) := by
  cases a with
  | v | atom | ask => rfl
  | node k l r =>
    simp only [check,run,project]
    cases h : d p k with
    | none => simp [run,project,h]
    | some f =>
      simp only [through]
      have il := ih l (by simp; omega)
      have ir := ih r (by simp; omega)
      simp only [Function.comp_def,il,ir]

-- Replacing every defining RHS at once is reversible. In the reverse
-- direction a reused position is justified only on a smaller owner.
theorem equivalence (d : Table) (s : Env) (b : Slots) :
    valid d s b ↔ ∀ p a t, b p a = some t → run d s t = run d s (check d b p a) := by
  constructor
  · intro h
    have sound (a : Ty) (p : Nat) : run d s (child d b p a) = project d p (run d s a) := by
      induction a using (measure (sizeOf : Ty → Nat)).wf.induction generalizing p with
      | h a ih =>
        rw [one]
        cases e : b p a with
        | some t => exact h p a t e
        | none => exact step d s b p a ih
    intro p a t e
    exact (h p a t e).trans (step d s b p a (fun u _ => sound u)).symm
  · intro h
    have sound (a : Ty) (p : Nat) : run d s (child d b p a) = project d p (run d s a) := by
      induction a using (measure (sizeOf : Ty → Nat)).wf.induction generalizing p with
      | h a ih =>
        rw [one]
        have ok := step d s b p a ih
        cases e : b p a with
        | some t => exact (h p a t e).trans ok
        | none => exact ok
    intro p a t e
    exact (h p a t e).trans (step d s b p a (fun u _ => sound u))

def z := v 2
def special (a : Ty) := node 9 a atom0
def test : Eqs := [(x,item (grow (op y))), (y,item (special x)), (z,item x)]
def slots : Slots := fun p a => if p = 0 ∧ a = grow y then some z else none
theorem intercept :
    check table slots 0 (special (grow y)) = fixedInt z ∧
    check table slots 0 (grow y) = grow (item y) ∧
    project table 0 (special (grow y)) = fixedInt (grow (item y)) := by decide +kernel

theorem forced (s : Env) :
    holds table s test ↔
      s 0 = grow (fixedInt (grow int)) ∧ s 1 = fixedInt (grow int) ∧ s 2 = grow int := by
  have eq : holds table s test ↔ s 0 = grow (s 1) ∧
      s 1 = fixedInt (project table 0 (s 0)) ∧ s 2 = project table 0 (s 0) := by
    simp only [test,holds,List.mem_cons,List.not_mem_nil,or_false]
    constructor
    · intro h
      exact ⟨h _ (Or.inl rfl),h _ (Or.inr (Or.inl rfl)),h _ (Or.inr (Or.inr rfl))⟩
    · rintro ⟨a,b,c⟩ _ (rfl|rfl|rfl)
      · exact a
      · exact b
      · exact c
  rw [eq]
  constructor
  · rintro ⟨a,b,c⟩
    have e : project table 0 (s 0) = grow int := by rw [a,b]; rfl
    rw [e] at b c
    exact ⟨by rw [a,b],b,c⟩
  · rintro ⟨a,b,c⟩
    rw [a,b,c]
    exact ⟨rfl,rfl,rfl⟩

#guard Spines.read [Spines.fact x (op (item y)),Spines.fact y (fixedInt (item x))] x == op (item y)
#guard Spines.read [Spines.fact x (grow (item x))] x == grow (item x)

theorem visible (s : Env) (h : holds table s [(x,grow (item x))]) :
    s 0 = grow (project table 0 (s 0)) :=
  h _ (List.mem_cons_self ..)
end Positions
end ConstraintStudy
