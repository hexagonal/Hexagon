import Constraints.Bundles
namespace ConstraintStudy
namespace Obligations
open CallStudy Inheritance Basis Bundles
variable {m : Nat} (p : Public m)

-- Even granting every proper base, a new predicate on a subject can
-- be false in an interpretation satisfying all declared implications.
def proper (c : Fin m) : Face m :=
  (List.finRange m).filter fun b => Paths.path p.bases c b && b != c

theorem independent (d : Levels p) (c : Fin m) :
    ¬ entails p (proper p c) c := by
  intro e
  obtain ⟨b,h,back⟩ := List.any_eq_true.mp ((exactHas ..).mpr e)
  simp only [proper,List.mem_filter,Bool.and_eq_true,bne_iff_ne] at h
  have down := (climbs p d h.2.1).resolve_left (Ne.symm h.2.2)
  have up := (climbs p d back).resolve_left h.2.2
  omega

theorem different (d : Levels p) (c : Fin m) :
    ¬ same p (proper p c) [c] := by
  intro h
  exact independent p d c fun P cl hp => (h P cl).mp hp c (by simp)

-- An unresolved marker participates in the generalisation test even when
-- it has no members. This concerns an open slot after ordinary discharge.
theorem nonempty (d : Levels p) (s : Face m) :
    basis p s = [] ↔ s = [] := by
  constructor
  · intro e
    cases s with
    | nil => rfl
    | cons a tail =>
      have h := covered p d (a::tail) a (List.any_eq_true.mpr ⟨a,by simp,Paths.start ..⟩)
      simp [e,has] at h
  · intro h; simp [basis,h,has]

-- No member of the marker itself blocks defaulting. Inherited operations
-- can still block it, even when the default has all the instances.
theorem blocked {b c : Fin m} (edge : (c,b) ∈ p.bases) (bad unit : Fin m → Prop)
    (fails : bad b) : ¬ defaultOK p [c] bad unit := by
  intro h
  exact h.1 ⟨b,List.any_eq_true.mpr ⟨c,by simp,Paths.step (Paths.start ..) edge⟩,fails⟩

theorem missing (c : Fin m) (unit : Fin m → Prop) (no : ¬unit c) :
    ¬defaultOK p [c] (fun _ => False) unit :=
  fun h => no (h.2 c (by simp))

-- An arithmetic minimum can have two roots.
-- A test for the entire conjunction is required. The older one-root
-- arithmetic predicate of Calls.Inheritance does not test this case.
def allOf (s goal : Face m) : Bool := goal.all (has p s)

theorem entailsAll (s goal : Face m) :
    allOf p s goal ↔ ∀ P, closed p P → contains s P → contains goal P := by
  rw [allOf,List.all_eq_true]
  constructor
  · exact fun h P cl r i v => (exactHas ..).mp (h i v) P cl r
  · exact fun h i v => (exactHas ..).mpr fun P cl r => h P cl r i v

theorem sameAll {s t a b : Face m} (h : same p s t) (k : same p a b) :
    allOf p s a = allOf p t b := by
  apply Bool.eq_iff_iff.mpr
  rw [entailsAll,entailsAll]
  exact ⟨fun u P c r => (k P c).mp (u P c ((h P c).mpr r)),
    fun u P c r => (k P c).mpr (u P c ((h P c).mp r))⟩

def separate : Public 2 := ⟨[],0,1⟩
theorem splitSupply :
    allOf separate [0] [0,1] = false ∧ allOf separate [1] [0,1] = false ∧
    allOf separate ([0] ++ [1]) [0,1] = true := by decide

-- A two-cycle breaks the minimal-basis algorithm: neither member is maximal.
def cycle : Public 2 := ⟨[(0,1),(1,0)],0,1⟩
theorem lost : basis cycle [0] = [] ∧ has cycle [0] 0 = true ∧ has cycle [] 0 = false := by
  decide
end Obligations
end ConstraintStudy
