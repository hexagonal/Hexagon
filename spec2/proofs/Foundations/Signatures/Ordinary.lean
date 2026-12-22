import Foundations.Signatures.Group
namespace Authority.Ordinary
open Short

-- After reading a written signature. Absence of bare entries and
-- nonemptiness of each group are structural properties of Entry.
structure Entry where
  subject : Ty .value
  first : String
  more : List String

def expand (e : Entry) := (e.first :: e.more).map fun op => Want.mk e.subject op

theorem grouped (es : List Entry) (w : Want) :
    w ∈ es.flatMap expand ↔ ∃ e ∈ es, w.target = e.subject ∧ w.op ∈ e.first :: e.more := by
  cases w
  simp [expand]
  grind

-- A focused negative test for ordinary derived Eq. Leave user-defined
-- constructors alone. Other established impossibilities can be checked
-- separately by ordinary resolution.
def arrowPart : Ty k → Bool
  | .arrow .. => true
  | .record r | .tuple r | .lacks _ r => arrowPart r
  | .field _ t r | .cons t r => arrowPart t || arrowPart r
  | _ => false

def useful (w : Want) :=
  !(names w.target).isEmpty && !(w.op == "Eq" && arrowPart w.target)

def accepts (outside : List Key) (h : Header) := bound outside h && h.wants.all useful

theorem nonempty (h : Header) (ok : accepts outer h = true) (w : Want) (m : w ∈ h.wants) :
    names w.target ≠ [] ∧ names w.target ⊆ outer ++ face h := by
  obtain ⟨b,u⟩ := Bool.and_eq_true_iff.mp ok
  refine ⟨?_,fun _ k => Short.complete b w m _ k⟩
  intro e
  have := List.all_eq_true.mp u w m
  simp [useful,e] at this

theorem impossible (e : Env) (a b : Ty .value) (r : Ty .row)
    (eq : Ground → Prop)
    (field : ∀ (row : Row) k x, eq (.record row) → row k = some x → eq x)
    (arrow : ∀ x y, ¬ eq (.arrow x y)) :
    ¬ eq (inst e (.record (.field "run" (.arrow a b) r))) := by
  intro ok
  apply arrow (inst e a) (inst e b)
  exact field (inst e (.field "run" (.arrow a b) r)) "run" _ ok (by simp [inst,put])

open Authority.Group
def aliasHeader : Header := ⟨.stop,.arrow a (.atom "String"),[⟨a,"Show"⟩]⟩
def header (w : Want) : Header := ⟨both.args,both.result,[w]⟩
#guard accepts [] aliasHeader
#guard accepts [] {both with wants := expand ⟨.record r,"Eq",["Show"]⟩}
#guard !(accepts [] (header ⟨.record (.field "name" (.atom "String") .empty),"Eq"⟩))
#guard !(accepts [] (header ⟨.record (.field "run" (.arrow a a) r),"Eq"⟩))
#guard !(accepts [] (header ⟨.record (.var .row "s"),"Eq"⟩))
end Authority.Ordinary
