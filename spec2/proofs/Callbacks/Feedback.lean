import Callbacks.Requests
namespace CallStudy
namespace Feedback
open Requests Requests.Term Spine Principal Visible

-- Membership by site. The caller can request the type of the open input,
-- and body reads can ask for it when they actually refer to the input.
-- A local independent producer has only its own captured references.
def asks (r : T) : Term → List T → Prop
  | input,expected => r ∈ expected
  | fixed _,_ => False
  | producer _ caps,_ => r ∈ caps
  | feedback b,expected => r ∈ expected ∨ r ∈ b.reads
  | joint l k,expected => asks r l expected ∨ asks r k expected
  | linked e,expected | bindLocal e,expected => asks r e expected
  | requireAt t e,_ => asks r e [t]
theorem collects (r s e d later) :
    r ∈ (collect s e d later).asks ↔ asks r e (d.toList ++ later) := by
  induction e generalizing d later <;> simp_all [asks,collect,or_assoc]

def allowed (s : Bool) (e : Term) (d : Option T) (other : List T) (x y : T) :=
  (x ∈ other ∨ asks x e d.toList) ∧
  (∀ r, r ∈ other ∨ asks r e d.toList → x ≤ r) ∧
  (∀ r ∈ other, fits s x r) ∧ written s x e d = some y

theorem exact (s e d other x y) :
    infer s e d other = some (x,y) ↔ allowed s e d other x y := by
  simp only [criterion,allowed,List.mem_append,collects,List.append_nil,and_assoc]

theorem sameAsWritten (s e d x) (h : ∀ r, asks r e d.toList → x ≤ r) (y) :
    infer s e d [x] = some (x,y) ↔ written s x e d = some y := by
  rw [exact,allowed]
  have g : ∀ r, r ∈ [x] ∨ asks r e d.toList → x ≤ r := by
    rintro r (m|a)
    · obtain rfl := List.mem_singleton.mp m; exact Nat.le_refl _
    · exact h r a
  rw [and_iff_right (Or.inl (List.mem_singleton_self x)),and_iff_right g]
  exact and_iff_right (by simp only [List.forall_mem_singleton]; exact Friendly.refl ..)

-- Conditional principal inference. Remaining equalities and predicates
-- may depend on both the chosen input and the converted result.
abbrev Pair := T × T
structure Tail where
  eqs : Pair → Equations
  predicates : Pair → Goals
  face : Pair → Shape
variable (j : Tail) (s : Bool) (e : Term) (d : Option T) (ext : List T)

def publish : Option (Shape × Goals) := do
  let p ← infer s e d ext
  match solve (j.eqs p) with
  | .impossible _ => none
  | .ok σ _ _ => some (act σ (j.face p), send σ (j.predicates p))

def admits (C : Theory) (t : Shape) :=
  ∃ p : Pair, allowed s e d ext p.1 p.2 ∧
     ∃ ρ, solves ρ (j.eqs p) ∧ honors C ρ (j.predicates p) ∧ act ρ (j.face p) = t

theorem principal (C : Theory) (t : Shape) :
    admits j s e d ext C t ↔
      ∃ q, publish j s e d ext = some q ∧ realizes C q t := by
  unfold admits publish
  have k (p : Pair) : allowed s e d ext p.1 p.2 ↔ infer s e d ext = some p :=
    (exact ..).symm
  simp only [k]
  cases infer s e d ext with
  | none => simp
  | some p =>
    simp only [Option.some.injEq,exists_eq_left',bind,Option.bind_some]
    cases solve (j.eqs p) with
    | impossible bad =>
      simp only [reduceCtorEq,false_and,exists_false,iff_false]
      rintro ⟨σ,h,_⟩
      exact bad σ h
    | ok σ good most =>
      simp only [Option.some.injEq,exists_eq_left',Principal.realizes,Principal.transport]
      constructor
      · rintro ⟨ρ,h,g,rfl⟩
        have f : act ρ ∘ σ = ρ := funext (most ρ h)
        exact ⟨ρ,by rwa [f],by rw [←comp,f]⟩
      · rintro ⟨δ,h,rfl⟩
        exact ⟨_,specialised good δ,h,comp ..⟩
end Feedback
end CallStudy
