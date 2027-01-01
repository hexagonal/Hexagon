import Constraints.Subjects
import Constraints.Evidence
namespace ConstraintStudy
namespace CallsWithBounds
open Visible Shape Evidence Kinds
-- Subject at binder 0, each member-local variable at its own successor.
-- One occurrence after freshening. No extra instance-selection key.
structure Header where
  subject : Cap
  face : Subjects.Form
  localBounds : List (Nat × Cap)

def names (h : Header) := (0,h.subject) :: h.localBounds.map (fun (i,k) => (i+1,k))
def goals (h : Header) : Goals := (names h).map fun (i,k) => (hole i,k)

def ok (h : Header) := ∀ r ∈ names h, Subjects.visible r.1 h.face = true

-- Keep all evidence parameters recoverable from the ordinary member type.
-- Evidence availability is a separate question.
theorem recoverable (h : Header) : ok h ↔
    ∀ r ∈ names h, Subjects.determines r.1 h.face := by
  simp only [ok,Subjects.criterion]

theorem distinct (h : Header) : (0,h.subject) ∉ h.localBounds.map
    (fun (i,k) => (i+1,k)) := by simp

-- The outer provider remains at the subject, independently of local bounds.
def rest (h : Header) : Goals := h.localBounds.map fun (i,k) => (hole (i+1),k)
theorem splitAtCall (d : DB) (h : Header) (ρ : Sub) :
    allPlans d (change ρ (goals h)) =
    plan d (ρ 0) h.subject ++ allPlans d (change ρ (rest h)) := by
  simp [goals,names,change,allPlans,act,rest,List.flatMap_map,Function.comp_def]

-- The same qualified equality solution as an ordinary function. Only
-- ordinary type equations decide the substitution. Every solution of them
-- reproduces the same evidence trace after filling pending requests.
theorem qualified (h : Header) (k : Sig) (ps : Equations) (d : DB) :
    (∀ ρ, respects k ρ → ¬ solves ρ ps) ∨
    ∃ σ, respects k σ ∧ solves σ ps ∧
      ∀ ρ, solves ρ ps → act ρ ∘ σ = ρ ∧
        allPlans d (change ρ (goals h)) =
        (allPlans d (change σ (goals h))).flatMap (fill d ρ) := by
  cases qualify k ps d (goals h) with
  | inl no => exact .inl no
  | inr s => exact .inr ⟨s.sub,s.kinded,s.sound,fun ρ p => by
      simpa only [s.exactTrace] using s.factor ρ p⟩

-- The occurrence test uses only the rigid spine of the header.
def fmt : Header :=
  ⟨4,Subjects.unary Subjects.a (Subjects.unary Subjects.b Subjects.text),[(0,5)]⟩
theorem valid : ok fmt := by simp [ok,names,fmt,Subjects.visible,Subjects.a,
  Subjects.b,Subjects.unary]
theorem concealed : ¬ ok {fmt with face := Subjects.unary Subjects.a (Subjects.item Subjects.b)} := by
  simp [ok,names,fmt,Subjects.visible,Subjects.a,Subjects.item,Subjects.b,Subjects.unary]

-- 10 Report, 20 Invoice, 21 Customer, 22 Bool.
def catalog : DB
  | 10,4 => some ⟨100,fun _ => []⟩
  | 20,5 => some ⟨200,fun _ => []⟩
  | 21,5 => some ⟨201,fun _ => []⟩
  | _,_ => none
def call (row : Nat) : Sub := fun i => if i = 0 then atom 10 else atom row
def trace (row) := allPlans catalog (change (call row) (goals fmt))
#guard trace 20 == [.use 10 4 100,.use 20 5 200]
#guard trace 21 == [.use 10 4 100,.use 21 5 201]
#guard trace 22 == [.use 10 4 100,.missing 22 5]
end CallsWithBounds
end ConstraintStudy
