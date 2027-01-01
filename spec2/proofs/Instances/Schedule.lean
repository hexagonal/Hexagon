import Instances.Split
namespace ConstraintStudy
namespace Schedule
open Visibility

-- Count edges whose source the provider can reach. Duplicates are harmless.
def count (g : Graph) (x : Nat) : Graph → Nat
  | [] => 0
  | (a,_) :: rest => (if a ∈ deps g x then 1 else 0) + count g x rest

theorem mono {g : Graph} {x y : Nat} (p : Path g x y) (es : Graph) :
    count g y es ≤ count g x es := by
  induction es with
  | nil => exact Nat.le_refl _
  | cons e rest ih =>
    obtain ⟨a,b⟩ := e
    have h : a ∈ deps g y → a ∈ deps g x := fun m =>
      (paths ..).mpr (HomeEvidence.trans p ((paths ..).mp m))
    simp only [count]
    split <;> split <;> first | omega | solve_by_elim [False.elim]

theorem strict {g : Graph} {x y : Nat} (p : Path g x y)
    (n : ¬ Path g y x) {es : Graph} (m : (x,y) ∈ es) :
    count g y es < count g x es := by
  induction es with
  | nil => simp at m
  | cons e rest ih =>
    obtain ⟨a,b⟩ := e
    rcases List.mem_cons.mp m with eq|mem
    · cases eq
      have yes : x ∈ deps g x := (paths ..).mpr .here
      have no : x ∉ deps g y := fun t => n ((paths ..).mp t)
      have := mono p rest
      simp only [count,ite_eq_left yes,ite_eq_right no]
      omega
    · have h : a ∈ deps g y → a ∈ deps g x := fun t =>
        (paths ..).mpr (HomeEvidence.trans p ((paths ..).mp t))
      have := ih mem
      simp only [count]
      split <;> split <;> first | omega | solve_by_elim [False.elim]

def rank (g : Graph) (x : Nat) := count g x g

theorem ranked (g : Graph) : Split.Ranked g (rank g) := by
  intro x y e
  have p : Path g x y := .step .here e
  refine ⟨mono p g, fun same => ?_⟩
  by_cases h : Path g y x
  · exact h
  · exact False.elim ((Nat.ne_of_lt (strict p h e)) same)

-- Given the handwritten providers, group exactly those components that
-- touch one. Independent components can share a rank. All implicit
-- requests are placed before explicit entries in this witness.
def grouped (g : Graph) (hand : Nat → Prop) (x : Nat) :=
  ∃ h, hand h ∧ Path g x h ∧ Path g h x

theorem whole (g : Graph) (hand : Nat → Prop) (x y : Nat)
    (h : grouped g hand x) (p : Path g x y) (q : Path g y x) :
    grouped g hand y := by
  obtain ⟨a,h,xa,ax⟩ := h
  exact ⟨a,h,HomeEvidence.trans q xa,HomeEvidence.trans ax p⟩

theorem need {g : Graph} {hand ext : Nat → Prop} {pos : Nat → Nat}
    (valid : Groups.Valid g pos ext) (inc : ∀ i, hand i → ext i) (x : Nat)
    (h : grouped g hand x) : ext x := by
  obtain ⟨a,ha,xa,ax⟩ := h
  exact (Groups.wholeCycle valid (inc a ha) ax xa).1

theorem schedule (g : Graph) (hand : Nat → Prop) :
    ∃ pos, Groups.Valid g pos (grouped g hand) ∧
      (∀ x, hand x → grouped g hand x) ∧
      (∀ x, ¬ grouped g hand x → pos x = 0) := by
  classical
  let pos (x : Nat) := if grouped g hand x then rank g x + 1 else 0
  have r : Split.Ranked g (fun x => rank g x + 1) := by
    intro x y e
    exact ⟨Nat.succ_le_succ ((ranked g x y e).1),
      fun he => (ranked g x y e).2 (Nat.succ.inj he)⟩
  refine ⟨pos, Split.fits r (whole g hand) ?_ ?_,
    fun x hx => ⟨x,hx,.here,.here⟩, fun x hx => ite_eq_right hx⟩
  · intro x hx
    exact ite_eq_left hx
  · intro x
    unfold pos
    split <;> omega
end Schedule
end ConstraintStudy
