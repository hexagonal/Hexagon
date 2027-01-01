import Calls.Choice

namespace ConstraintStudy
namespace Basis
open CallStudy Inheritance
variable {m : Nat} (p : Public m)

-- A compiler can assign these levels by topologically sorting the nominal
-- constraints by resolved identity. A base is earlier than its child.
structure Levels (p : Public m) where
  level : Fin m → Nat
  bound : ∀ i, level i < m
  lower : ∀ i j, (i,j) ∈ p.bases → level j < level i

def basis (s : Face m) : Face m :=
  (List.finRange m).filter fun i =>
    has p s i && !(List.finRange m).any fun j =>
      has p s j && (j != i) && Paths.path p.bases j i

theorem member (s : Face m) (i : Fin m) :
    i ∈ basis p s ↔ has p s i ∧
      ∀ j, has p s j → Paths.path p.bases j i → j = i := by
  simp [basis]
  grind

theorem climbs (d : Levels p) {i j : Fin m} (h : Paths.path p.bases j i) :
    j = i ∨ d.level i < d.level j := by
  apply Paths.induct h (fun k => j = k ∨ d.level k < d.level j) (.inl rfl)
  intro a b e prev
  have := d.lower a b e
  rcases prev with rfl|l <;> right <;> omega

theorem above {s : Face m} {a b : Fin m} (h : has p s a)
    (e : Paths.path p.bases a b) : has p s b := by
  obtain ⟨j,hj,pj⟩ := List.any_eq_true.mp h
  exact List.any_eq_true.mpr ⟨j,hj,Paths.trans pj e⟩

-- Every equivalent list of nominal requirements must literally include
-- each strongest atom. No choice of grouping or wording can omit one.
theorem mandatory {s t : Face m} (h : same p s t) :
    ∀ i ∈ basis p s, i ∈ t := by
  intro i hi
  obtain ⟨hs,top⟩ := (member p s i).mp hi
  have ht := (exactHas p t i).mpr fun P c r => (exactHas p s i).mp hs P c ((h P c).mpr r)
  obtain ⟨j,hj,e⟩ := List.any_eq_true.mp ht
  have w := (exactHas p s j).mpr fun P c r => (h P c).mp r j hj
  exact (top j w e) ▸ hj

theorem covered (d : Levels p) (s : Face m) (i : Fin m)
    (h : has p s i) : has p (basis p s) i := by
  by_cases hi : i ∈ basis p s
  · exact List.any_eq_true.mpr ⟨i,hi,Paths.start ..⟩
  rw [member] at hi
  have fail : ¬ ∀ j, has p s j → Paths.path p.bases j i → j = i :=
    fun e => hi ⟨h,e⟩
  obtain ⟨j,hj,edge,ne⟩ := by
    simpa only [Classical.not_forall,not_imp] using fail
  have lt := (climbs p d edge).resolve_left ne
  exact above p (covered d s j hj) edge
termination_by m - d.level i
decreasing_by
  have := d.bound j
  omega

theorem faithful (d : Levels p) (s : Face m) : same p s (basis p s) := by
  intro P c
  constructor
  · exact fun h i hi => (exactHas p s i).mp ((member p s i).mp hi).1 P c h
  · intro h i hi
    exact (exactHas ..).mp (covered p d s i (List.any_eq_true.mpr ⟨i,hi,Paths.start ..⟩)) P c h

theorem unique {s t : Face m} (e : same p s t) : basis p s = basis p t := by
  have eq : has p s = has p t := by
    funext i
    apply Bool.eq_iff_iff.mpr
    rw [exactHas,exactHas]
    exact ⟨fun h P c r => h P c ((e P c).mpr r), fun h P c r => h P c ((e P c).mp r)⟩
  simp only [basis,eq]

theorem normal (d : Levels p) (s t : Face m) :
    same p s t ↔ basis p s = basis p t := by
  refine ⟨unique p, ?_⟩
  intro h P c
  rw [faithful p d s P c, faithful p d t P c,h]

theorem mergeBasis (d : Levels p) (s t : Face m) :
    basis p (basis p s ++ basis p t) = basis p (s ++ t) := by
  apply unique
  intro P c
  have law (u v : Face m) : contains (u ++ v) P ↔ contains u P ∧ contains v P := by
    simp [contains,List.mem_append]; grind
  rw [law,law, ← faithful p d s P c, ← faithful p d t P c]

theorem call (d : Levels p) {n : Nat} (g : Simple.Graph n) (s : Fin n → Face m)
    (w : Choice.World m) (ok : ∀ k, closed p (fun a => w k a = true)) :
    Choice.check p g s w = Choice.check p g (fun i => basis p (s i)) w :=
  Choice.forward p g s (fun i => faithful p d (s i)) w ok
end Basis
end ConstraintStudy
