import Foundations.Unifier
namespace Business
open Visible Shape

-- A caller supplies a finite record. Interned labels serve as keys.
abbrev Row (A : Type) := Nat → Option A
abbrev Schema := Row Shape
def put {A : Type} (p : Row A) (k : Nat) (a : A) : Row A :=
  fun j => if j = k then some a else p j
def withoutKey {A : Type} (p : Row A) (k : Nat) : Row A :=
  fun j => if j = k then none else p j

-- Two whole types share the same uniquely determined remainder.
theorem shared {A : Type} (p q : Row A) (k : Nat) (a b : A) :
    (p k = some a ∧ q = put p k b) ↔
    ∃ r : Row A, r k = none ∧ p = put r k a ∧ q = put r k b := by
  constructor
  · rintro ⟨h,rfl⟩
    refine ⟨withoutKey p k,by simp [withoutKey],?_,?_⟩ <;> funext j <;>
      by_cases e : j = k <;> simp [e,put,withoutKey,h]
  · rintro ⟨r,_,rfl,rfl⟩
    refine ⟨by simp [put],?_⟩
    funext j; by_cases e : j = k <;> simp [put,e]

theorem uniqueRest {A : Type} (r : Row A) (k : Nat) (x : A) (h : r k = none) :
    withoutKey (put r k x) k = r := by
  funext j; by_cases e : j = k <;> simp [put,withoutKey,e,h]

theorem withType (p : Schema) (k : Nat) (a : Shape) (h : p k = some a) :
    put p k a = p := by
  funext j; by_cases e : j = k <;> simp [put,e,h]

-- These results work on values too. The shape relation alone does not
-- guarantee that a term uses put or preserves unmentioned values.
theorem unchanged {A : Type} (p : Row A) (i j : Nat) (b : A) (h : j ≠ i) :
    put p i b j = p j := by simp [put,h]

def allFields (C : Shape → Prop) (p : Schema) := ∀ k t, p k = some t → C t

theorem wholeAfter (C : Shape → Prop) (p : Schema) (k : Nat) (b : Shape) :
    allFields C (put p k b) ↔ C b ∧ allFields C (withoutKey p k) := by
  constructor
  · intro h
    refine ⟨h k b (by simp [put]),?_⟩
    intro j t ht
    by_cases e : j = k
    · simp [withoutKey,e] at ht
    · exact h j t (by simpa [put,withoutKey,e] using ht)
  · rintro ⟨hc,hr⟩ j t ht
    by_cases e : j = k
    · simp [put,e] at ht; subst t; exact hc
    · exact hr j t (by simpa [put,withoutKey,e] using ht)

theorem closed {ps : Equations} (σ δ : Sub) (h : solves σ ps) :
    solves (act δ ∘ σ) ps := by
  induction ps with
  | nil => trivial
  | cons e ps ih =>
    rcases e with ⟨s,t⟩
    exact ⟨by rw [comp,comp,h.1], ih h.2⟩

end Business
