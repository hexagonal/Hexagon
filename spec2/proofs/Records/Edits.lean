-- Principal types for any fixed sequence of record edits, removal included.
import Records.Business
namespace Edits
open Visible Shape
open Business (Schema Row allFields closed)

def upd {A : Type} (p : Row A) (k : Nat) (o : Option A) : Row A := fun j => if j = k then o else p j

-- none means absent. add: none/some. set, replace, read: some/some.
-- remove: some/none. A bare "no total" test: none/none.
structure Step where
  key : Nat
  src : Option Shape
  dst : Option Shape
  cap : Shape → Prop     -- a componentwise need of the whole record after the step

def run (ρ : Sub) : List Step → Schema → Schema
  | [], p => p
  | e::es, p => run ρ es (upd p e.key (e.dst.map (act ρ)))
def valid (ρ : Sub) : List Step → Schema → Prop
  | [], _ => True
  | e::es, p => p e.key = e.src.map (act ρ) ∧
      allFields e.cap (upd p e.key (e.dst.map (act ρ))) ∧
      valid ρ es (upd p e.key (e.dst.map (act ρ)))
def first : List Step → Nat → Option (Option Shape)
  | [], _ => none
  | e::es, k => if k = e.key then some e.src else first es k
def inputs (ρ : Sub) (es : List Step) (p : Schema) :=
  ∀ k src, first es k = some src → p k = src.map (act ρ)
def link : Option Shape → Option (Option Shape) → Equations
  | _, none => []
  | none, some none => []
  | some a, some (some b) => [(a,b)]
  | _, some _ => [(atom 0,atom 1)]
def equations : List Step → Equations
  | [] => []
  | e::es => link e.dst (first es e.key) ++ equations es
def obligations (ρ : Sub) : List Step → Schema → Prop
  | [], _ => True
  | e::es, p => allFields e.cap (upd p e.key (e.dst.map (act ρ))) ∧
      obligations ρ es (upd p e.key (e.dst.map (act ρ)))

theorem next (ρ : Sub) (d : Option Shape) (f : Option (Option Shape)) :
    solves ρ (link d f) ↔ ∀ a, f = some a → d.map (act ρ) = a.map (act ρ) := by
  rcases d with _|d <;> rcases f with _|_|f <;> simp [link,solves,act]

theorem shift (ρ : Sub) (e : Step) (es : List Step) (p : Schema) :
    (p e.key = e.src.map (act ρ) ∧ inputs ρ es (upd p e.key (e.dst.map (act ρ)))) ↔
    (inputs ρ (e::es) p ∧ solves ρ (link e.dst (first es e.key))) := by
  rw [next]
  constructor
  · rintro ⟨head,tail⟩
    constructor
    · intro k a h
      by_cases eq : k = e.key
      · subst k; simp [first] at h; subst a; exact head
      · simpa [upd,eq] using tail k a (by simpa [first,eq] using h)
    · intro a h; simpa [upd] using tail e.key a h
  · rintro ⟨full,m⟩
    refine ⟨full e.key e.src (by simp [first]),fun k a h => ?_⟩
    by_cases eq : k = e.key
    · subst k; simpa [upd] using m a h
    · simpa [upd,eq] using full k a (by simpa [first,eq] using h)

theorem join (ρ : Sub) (x y : Equations) : solves ρ (x ++ y) ↔ solves ρ x ∧ solves ρ y := by
  induction x with
  | nil => simp [solves]
  | cons e xs ih => cases e; simp [solves,ih,and_assoc]

theorem compile (ρ : Sub) (es : List Step) (p : Schema) :
    valid ρ es p ↔ inputs ρ es p ∧ solves ρ (equations es) ∧ obligations ρ es p := by
  induction es generalizing p with
  | nil => simp [inputs,first,valid,equations,solves,obligations]
  | cons e es ih =>
    rw [valid,ih,equations,join,obligations]
    have h := shift ρ e es p
    grind

-- Either no record fits, or one most general substitution describes all of them.
theorem principal (es : List Step) :
    (∀ p q, ¬ ∃ ρ, valid ρ es p ∧ q = run ρ es p) ∨
    ∃ σ, ∀ p q, (∃ ρ, valid ρ es p ∧ q = run ρ es p) ↔
      ∃ δ : Sub, inputs (act δ ∘ σ) es p ∧ obligations (act δ ∘ σ) es p ∧
        q = run (act δ ∘ σ) es p := by
  cases solve (equations es) with
  | impossible bad => left; rintro p q ⟨ρ,h,_⟩; exact bad ρ ((compile ρ es p).mp h).2.1
  | ok σ good best =>
    right; refine ⟨σ,fun p q => ⟨?_,?_⟩⟩
    · rintro ⟨ρ,h,out⟩
      obtain ⟨i,sol,req⟩ := (compile ρ es p).mp h
      refine ⟨ρ,?_⟩
      rw [show act ρ ∘ σ = ρ from funext (best ρ sol)]
      exact ⟨i,req,out⟩
    · rintro ⟨δ,i,req,out⟩
      exact ⟨_,(compile _ es p).mpr ⟨i,closed σ δ good,req⟩,out⟩

-- remove then add has exactly the inputs and results of replace.
def free (_ : Shape) := True
theorem removeAdd (ρ : Sub) (k : Nat) (a b : Shape) (p : Schema) :
    (valid ρ [⟨k,some a,none,free⟩,⟨k,none,some b,free⟩] p ↔ valid ρ [⟨k,some a,some b,free⟩] p) ∧
    run ρ [⟨k,some a,none,free⟩,⟨k,none,some b,free⟩] p = run ρ [⟨k,some a,some b,free⟩] p := by
  constructor
  · simp [valid,upd,free,allFields]
  · funext j; by_cases h : j = k <;> simp [run,upd,h]

-- `if flag then { row add a = 1 } else { row add b = 2 }` fits no row at all.
theorem twoAdds (r : Schema) (a b : Nat) (x y : Shape) (ne : a ≠ b) (ha : r a = none) :
    upd r a (some x) ≠ upd r b (some y) := by
  intro h; have := congrFun h a; simp [upd,ne,ha] at this
end Edits
