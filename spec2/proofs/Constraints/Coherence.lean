namespace ConstraintStudy
namespace Coherence

-- Fix a subject. E is the evidence for each class. An abstract observation
-- stands for all admissible observations of its interface at this subject.
structure System where
  E : Nat → Type
  O : Nat → Type
  observe : (i : Nat) → E i → O i
  standard : (i : Nat) → E i
  base : Nat → Nat → Prop
  project : ∀ {i j}, base i j → E i → E j

variable (s : System)
def canonical (i : Nat) (e : s.E i) :=
  s.observe i e = s.observe i (s.standard i)

-- All vertices here are available. This proof does not manufacture
-- instances or infer laws from their mere existence.
def edgeLaw := ∀ {i j} (p : s.base i j) (e : s.E i),
  canonical s i e → canonical s j (s.project p e)

inductive Route : Nat → Nat → Type where
  | stay (i : Nat) : Route i i
  | step {i j k} : Route i j → s.base j k → Route i k

def travel {i j} (r : Route s i j) (e : s.E i) : s.E j :=
  match r with
  | .stay _ => e
  | .step path edge => s.project edge (travel path e)

theorem routes (law : edgeLaw s) {i j} (r : Route s i j) (e : s.E i)
    (good : canonical s i e) : canonical s j (travel s r e) := by
  induction r with
  | stay => exact good
  | step _ p ih => exact law p _ ih

theorem diamond (law : edgeLaw s) {i j} (p q : Route s i j) (e f : s.E i)
    (a : canonical s i e) (b : canonical s i f) :
    s.observe j (travel s p e) = s.observe j (travel s q f) :=
  (routes s law p e a).trans (routes s law q f b).symm

-- A simple implementation rule: reference the designated base directly.
theorem byReference
    (ref : ∀ {i j} (p : s.base i j) (e : s.E i), s.project p e = s.standard j) :
    edgeLaw s := by
  intro i j p e _
  rw [ref p e]; rfl

-- Sharing a law does not specify an implementation.
def eqBy (f : Nat → Nat) (x y : Nat) := f x = f y
theorem lawful (f : Nat → Nat) : Equivalence (eqBy f) :=
  ⟨fun _ => rfl,fun h => h.symm,fun h g => h.trans g⟩
theorem disagree : eqBy (· % 2) 1 3 ∧ ¬eqBy id 1 3 := by unfold eqBy; decide
end Coherence
end ConstraintStudy
