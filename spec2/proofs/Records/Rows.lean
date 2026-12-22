import Foundations.Signatures.Calls
namespace Authority.Rows
open Short Authority.Calls

-- Fix one shared remainder r in a monomorphic component. Each explicit
-- field and each 'no' on r contributes an exclusion. Positive additions
-- are already ordinary type equations. No unknown value types are chosen.
def lacksAll (r : Row) (names : List String) := ∀ k ∈ names, r k = none
def claims (direct : Nat → List String) (label : String) (members : List Nat) :=
  members.filter fun i => decide (label ∈ direct i)

def required (es : List Edge) (direct : Nat → List String) (members : List Nat)
    (i : Nat) (label : String) := i ∈ need (claims direct label members) es

theorem requiredIff (es : List Edge) (d : Nat → List String) (ms : List Nat) (i : Nat)
    (l : String) : required es d ms i l ↔ ∃ j ∈ ms, Path es i j ∧ l ∈ d j := by
  rw [required,reaches]
  simp only [claims,List.mem_filter,decide_eq_true_eq]
  grind

-- Give an entry point exactly the exclusions on every shared row it
-- passes unchanged. This does not force unrelated members to share.
theorem exact (es : List Edge) (d : Nat → List String) (ms : List Nat) (i : Nat) (r : Row) :
    (∀ l, required es d ms i l → r l = none) ↔
      ∀ j ∈ ms, Path es i j → lacksAll r (d j) := by
  simp only [requiredIff,lacksAll]
  grind

theorem uniform (es : List Edge) (d : Nat → List String) (ms : List Nat) (i : Nat) (r : Row)
    (all : ∀ j ∈ ms, Path es i j) :
    (∀ l, required es d ms i l → r l = none) ↔ lacksAll r (ms.flatMap d) := by
  rw [exact]
  simp only [lacksAll,List.mem_flatMap]
  grind

-- Restoring a hidden exclusion is necessary precisely when the visible
-- signature does not already imply it. A one-field row witnesses necessity.
theorem discharge (visible : List String) (label : String) :
    (∀ r, lacksAll r visible → r label = none) ↔ label ∈ visible := by
  constructor
  · intro h
    apply Classical.byContradiction
    intro m
    let r := put label (.atom "Bool") (fun _ => none)
    have ok : lacksAll r visible := by
      intro k mem
      have ne : k ≠ label := fun e => m (e ▸ mem)
      simp [r,put,ne]
    have bad := h r ok
    simp [r,put] at bad
  · exact fun h _ ok => ok _ h

def restrictions (i : Nat) := if i = 0 then ["invoice"] else ["receipt"]
def row : Row := put "receipt" (.atom "Bool") (fun _ => none)
theorem extra :
    lacksAll row (restrictions 0) ∧
    (¬ ∀ l, required cycle restrictions [0,1] 0 l → row l = none) ∧
    (∀ l, required [] restrictions [0,1] 0 l → row l = none) := by
  have ok : lacksAll row (restrictions 0) := by simp [lacksAll,restrictions,row,put]
  refine ⟨ok,?_,?_⟩
  · intro h
    have m : required cycle restrictions [0,1] 0 "receipt" :=
      (requiredIff ..).mpr ⟨1,by simp,.next (by simp [cycle]) (.refl _),by simp [restrictions]⟩
    have bad := h _ m
    simp [row,put] at bad
  · rw [exact]
    intro j _ p
    cases p with
    | refl => exact ok
    | next h _ => contradiction
end Authority.Rows
