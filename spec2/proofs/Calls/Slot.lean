import Calls.Choice
namespace CallStudy
namespace Slot
open Inheritance Friendly
-- A local position whose supplies are ready. A scalar lower bound from
-- faithful reception has the same test as an extracted scalar value.
-- Only provide it here when the earlier callback rules permit its use.
abbrev Input := Bool × Nat
variable {m : Nat} (p : Public m) (s : Face m)
def candidate (xs : List Input) := xs.foldr (fun e r => max e.2 r) (rank p s)
def legal (xs : List Input) (k : Nat) :=
  k ≤ 3 ∧ arithmetic p s k ∧ ∀ e ∈ xs, view e.1 e.2 k
def least (xs : List Input) (k : Nat) :=
  legal p s xs k ∧ ∀ j, legal p s xs j → k ≤ j
theorem below (xs : List Input) (k : Nat) :
    candidate p s xs ≤ k ↔ arithmetic p s k ∧ ∀ e ∈ xs, e.2 ≤ k := by
  induction xs with
  | nil => simp [candidate,exactRank]
  | cons e xs ih =>
    change max e.2 (candidate p s xs) ≤ k ↔ _
    rw [Nat.max_le,ih,List.forall_mem_cons]
    grind
theorem under {xs : List Input} {k : Nat} (h : legal p s xs k) :
    candidate p s xs ≤ k :=
  (below ..).mpr ⟨h.2.1,fun e a => (h.2.2 e a).1⟩
-- If the proposed minimum cannot receive a stored Dec, then neither
-- can any larger exact built-in. The obstruction is terminal.
theorem attainable {xs : List Input} {k : Nat} (h : legal p s xs k) :
    legal p s xs (candidate p s xs) := by
  have v := under p s h
  have b := (below p s xs _).mp (Nat.le_refl _)
  refine ⟨Nat.le_trans v h.1,b.1,?_⟩
  intro e a
  refine ⟨b.2 e a,?_⟩
  intro fixed d r
  exact (h.2.2 e a).2 fixed d (Nat.le_antisymm h.1 (r ▸ v))
def select (xs : List Input) : Option Nat :=
  let k := candidate p s xs
  if k ≤ 3 ∧ ∀ e ∈ xs, view e.1 e.2 k then some k else none
theorem correct (xs : List Input) (k : Nat) :
    select p s xs = some k ↔ least p s xs k := by
  constructor
  · unfold select
    dsimp
    split
    · intro h; cases h
      rename_i a
      exact ⟨⟨a.1,((below p s xs _).mp (Nat.le_refl _)).1,a.2⟩,
        fun _ b => under p s b⟩
    · simp
  · rintro ⟨a,b⟩
    have e := Nat.le_antisymm (under p s a) (b _ (attainable p s a))
    simp only [select,e,ite_eq_left (And.intro a.1 a.2.2)]
theorem complete (xs : List Input) :
    select p s xs ≠ none ↔ ∃ k, legal p s xs k := by
  constructor
  · intro h
    obtain ⟨a,b⟩ := Option.ne_none_iff_exists'.mp h
    exact ⟨a,((correct ..).mp b).1⟩
  · rintro ⟨k,l⟩
    exact Option.ne_none_iff_exists'.mpr ⟨_,(correct ..).mpr
      ⟨attainable p s l,fun _ h => under p s h⟩⟩
-- Replace scalar contributions by one faithful reception bound.
-- The bound cannot replace a stored conversion.
theorem collapse (a b : Nat) (xs : List Input) :
    select p s ((false,a)::(false,b)::xs) =
    select p s ((false,max a b)::xs) := by
  apply Option.ext
  intro k
  simp only [correct,least,legal,List.forall_mem_cons,view,Nat.max_le]
  simp [and_assoc]
-- Distinguish the eligible use of the concrete solver from a generic
-- position which must keep its public requirements.
inductive Outcome where
  | residual | reject | pick (k : Nat)
  deriving DecidableEq, Repr
def resolve (xs : List Input) : Outcome :=
  if xs.isEmpty then .residual
  else ((select p s xs).map Outcome.pick).getD .reject
theorem noAnchor : resolve p s [] = .residual := rfl
theorem reportBoth (xs : List Input) :
    resolve p s ((false,0)::(false,1)::xs) =
      resolve p s ((false,1)::xs) := by
  simp [resolve,collapse]
-- A consumer can use the public signature before choosing a shared state.
-- If it first checks a fresh body at a fixed state, that body has its own
-- widening site. A return to the earlier state then requires equality.
theorem feedback (a z : Nat) (h : select p s [(false,a)] = some z) :
    view false z a ↔ z = a := by
  have k : view false a z :=
    ((correct ..).mp h).1.2.2 (false,a) (by simp)
  exact ⟨fun v => Friendly.antisymm v k,fun e => e ▸ Friendly.refl ..⟩
theorem fractional (a : Nat) (b : a ≤ 3) (h : entails p s p.frac) :
    select p s [(false,a)] = some 3 := by
  apply (correct ..).mpr
  refine ⟨⟨Nat.le_refl _,⟨fun _ => by decide,fun _ => by decide⟩,?_⟩,?_⟩
  · simpa [view] using b
  · exact fun _ v => v.2.1.2 h
theorem storedFractional (a : Nat) (b : a ≤ 3) (h : entails p s p.frac) :
    (select p s [(true,a)] = some 3 ↔ a ≠ 2) ∧
    (select p s [(true,a)] = none ↔ a = 2) := by
  have u (k) (l : legal p s [(true,a)] k) : k = 3 :=
    Nat.le_antisymm l.1 (l.2.1.2 h)
  have v : select p s [(true,a)] = some 3 ↔ a ≠ 2 := by
    rw [correct]
    constructor
    · exact fun l e => (l.1.2.2 (true,a) (by simp)).2 rfl e rfl
    · intro e
      refine ⟨⟨Nat.le_refl _,⟨fun _ => by decide,fun _ => by decide⟩,?_⟩,?_⟩
      · simp [view,b,e]
      · exact fun _ l => l.2.1.2 h
  refine ⟨v,?_⟩
  cases r : select p s [(true,a)] with
  | none => simp [r] at v; simp [v]
  | some k =>
    have f := u k ((correct ..).mp r).1
    subst k
    simp [r] at v
    simp [v]
end Slot
end CallStudy
