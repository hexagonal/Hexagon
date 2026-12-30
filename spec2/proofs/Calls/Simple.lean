import Calls.Paths
namespace CallStudy
namespace Simple
open Friendly Closure
-- One already identified, homogeneous component. An exact vertex has
-- the same lower and upper bound. Represent equality by two links.
structure Graph (n : Nat) where
  stored : Bool
  edges : Paths.E n
  low : Fin n → List Nat
  ask : Fin n → List Nat
  input : Fin n → Bool
variable {n : Nat} (g : Graph n)
abbrev X (n : Nat) := Env (Fin n)
def uses (i : Fin n) := (List.finRange n).flatMap fun j =>
  if Paths.path g.edges i j then g.ask j else []
theorem mem (i : Fin n) (k : Nat) :
    k ∈ uses g i ↔ ∃ j, Paths.path g.edges i j ∧ k ∈ g.ask j := by
  simp [uses,List.mem_flatMap]
def pin (i : Fin n) := if g.input i then (uses g i).min? else none
theorem picked (i : Fin n) (k : Nat) :
    pin g i = some k ↔ g.input i = true ∧ k ∈ uses g i ∧ ∀ a ∈ uses g i, k ≤ a := by
  cases h : g.input i <;> simp [pin,h,List.min?_eq_some_iff]
def fits (x : X n) :=
  (∀ i, x i ≤ 3) ∧ (∀ i, ∀ k ∈ g.low i, view g.stored k (x i)) ∧
  (∀ i, ∀ k ∈ g.ask i, view g.stored (x i) k) ∧
  ∀ e ∈ g.edges, view g.stored (x e.1) (x e.2)
instance (x : X n) : Decidable (fits g x) := by unfold fits; infer_instance
theorem along {x : X n} (m : fits g x) {i j : Fin n} (p : Paths.path g.edges i j) :
    view g.stored (x i) (x j) :=
  Paths.induct p (fun v => view g.stored (x i) (x v)) (Friendly.refl ..)
    (fun u v e a => Friendly.trans a (m.2.2.2 (u,v) e))
theorem requested {x : X n} (m : fits g x) {i : Fin n} {k : Nat} (e : k ∈ uses g i) :
    view g.stored (x i) k := by
  obtain ⟨j,p,a⟩ := (mem ..).mp e
  exact Friendly.trans (along g m p) (m.2.2.1 j k a)

-- Legal solutions in which every requested input takes an actual request.
def anchored (x : X n) := fits g x ∧ ∀ i, g.input i → uses g i ≠ [] → x i ∈ uses g i
def pinned (x : X n) := fits g x ∧ ∀ i, ∀ k ∈ pin g i, x i = k
instance (x : X n) : Decidable (pinned g x) := by unfold pinned; infer_instance
theorem criterion (x : X n) : pinned g x ↔ anchored g x := by
  constructor
  · rintro ⟨m,p⟩
    refine ⟨m,?_⟩
    intro i a b
    cases h : (uses g i).min? with
    | none => exact False.elim (b (List.min?_eq_none_iff.mp h))
    | some k =>
      rw [p i k (by change pin g i = some k; simp [pin,a,h])]
      exact List.min?_mem h
  · rintro ⟨m,c⟩
    refine ⟨m,?_⟩
    intro i k e
    obtain ⟨a,b,l⟩ := (picked g i k).mp e
    exact Nat.le_antisymm (requested g m b).1
      (l _ (c i a (by intro emp; simp [emp] at b)))

def seeds (i : Fin n) := g.low i ++ (pin g i).toList
def floors (i : Fin n) := (List.finRange n).flatMap fun j =>
  if Paths.path g.edges j i then seeds g j else []
theorem floorMem (i : Fin n) (k : Nat) : k ∈ floors g i ↔
    ∃ j, Paths.path g.edges j i ∧ (k ∈ g.low j ∨ pin g j = some k) := by
  simp [floors,seeds,List.mem_flatMap]
def out (i : Fin n) := ((floors g i).max?).getD 0
theorem origin (i : Fin n) : out g i = 0 ∨ out g i ∈ floors g i := by
  unfold out
  cases h : (floors g i).max? with
  | none => exact .inl rfl
  | some k => exact .inr (List.max?_mem h)
theorem above {i : Fin n} {k : Nat} (a : k ∈ floors g i) : k ≤ out g i := by
  unfold out
  cases h : (floors g i).max? with
  | none => simp [List.max?_eq_none_iff.mp h] at a
  | some b => exact (List.max?_eq_some_iff.mp h).2 k a
theorem under {x : X n} (m : pinned g x) {i : Fin n} {k : Nat} (a : k ∈ floors g i) :
    view g.stored k (x i) := by
  obtain ⟨j,p,b⟩ := (floorMem ..).mp a
  have v := along g m.1 p
  rcases b with b|b
  · exact Friendly.trans (m.1.2.1 j k b) v
  · rwa [← m.2 j k b]
theorem least {x : X n} (m : pinned g x) (i : Fin n) : view g.stored (out g i) (x i) := by
  rcases origin g i with h|h
  · simp [view,h]
  · exact under g m h

-- Numerical maxima alone would be wrong for stored Dec and Rat. Whenever
-- a solution exists, every contributing floor really can reach the maximum.
theorem holds {x : X n} (m : pinned g x) {i : Fin n} {k : Nat} (b : k ∈ floors g i) :
    view g.stored k (out g i) := by
  have a := under g m b
  have c := least g m i
  have d := m.1.1 i
  have e := above g b
  unfold view at *
  grind
theorem realizes {x : X n} (m : pinned g x) : pinned g (out g) := by
  refine ⟨⟨fun i => Nat.le_trans (least g m i).1 (m.1.1 i),?_,?_,?_⟩,?_⟩
  · intro i k b
    exact holds g m ((floorMem ..).mpr ⟨i,Paths.start ..,.inl b⟩)
  · intro i k b
    exact Friendly.trans (least g m i) (m.1.2.2.1 i k b)
  · rintro ⟨i,j⟩ e
    change view _ (out g i) (out g j)
    rcases origin g i with h|h
    · simp [view,h]
    · obtain ⟨k,p,b⟩ := (floorMem ..).mp h
      exact holds g m ((floorMem ..).mpr ⟨k,Paths.step p e,b⟩)
  · intro i k e
    exact Nat.le_antisymm (Nat.le_trans (least g m i).1 (Nat.le_of_eq (m.2 i k e)))
      (above g ((floorMem ..).mpr ⟨i,Paths.start ..,.inr e⟩))
def run := if pinned g (out g) then some (out g) else none
theorem complete : run g ≠ none ↔ ∃ x, anchored g x := by
  unfold run
  split
  · exact iff_of_true (by simp) ⟨_,(criterion ..).mp ‹_›⟩
  · simp only [ne_eq,not_true_eq_false,false_iff,not_exists]
    exact fun x m => ‹¬ pinned g (out g)› (realizes g ((criterion ..).mpr m))
end Simple
end CallStudy
