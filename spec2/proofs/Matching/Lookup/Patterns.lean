import Matching.Lookup.Principal
namespace Patterns
open Visible Shape Lookup OpenMatch

-- A small resolved pattern language. Name checks allocate one variable
-- per arm binder, reused across alternatives. Signature variables are
-- fresh per occurrence. A deferred signature only connects its slots to
-- the subject once an accessible owner is known.
inductive Pat where
  | wild
  | bind (slot : Shape)
  | test (needs : Shape → Prop)
  | unpack (input output : Shape) (child : Pat)
  | pending (entries : Nat → Option Equations)
  | both (p q : Pat)

-- 'both' combines simultaneous typing obligations. It represents either
-- two arms on one subject or two alternatives, never runtime conjunction.
def fits (u : Sub) (x : Shape) : Pat → Prop
  | .wild => True
  | .bind t => act u x = act u t
  | .test c => c (act u x)
  | .unpack a b p => act u x = act u a ∧ fits u b p
  | .pending table => ∃ n es, head (act u x) = some n ∧ table n = some es ∧ solves u es
  | .both p q => fits u x p ∧ fits u x q

structure Plan where
  eqs : Equations
  tasks : List Lookup.Task
  needs : Requests

def combine (a b : Plan) : Plan :=
  ⟨a.eqs ++ b.eqs,a.tasks ++ b.tasks,a.needs ++ b.needs⟩

def collect (x : Shape) : Pat → Plan
  | .wild => ⟨[],[],[]⟩
  | .bind t => ⟨[(x,t)],[],[]⟩
  | .test c => ⟨[],[],[(x,c)]⟩
  | .unpack a b p => combine ⟨[(x,a)],[],[]⟩ (collect b p)
  | .pending table => ⟨[],[⟨x,table⟩],[]⟩
  | .both p q => combine (collect x p) (collect x q)

def meaning (u : Sub) (a : Plan) :=
  models false a.eqs a.tasks u ∧ sat u a.needs

theorem combineIff (u : Sub) (a b : Plan) :
    meaning u (combine a b) ↔ meaning u a ∧ meaning u b := by
  simp only [meaning,combine,models,concat,sat,List.mem_append,or_imp,forall_and]
  grind

theorem compiled (u : Sub) (x : Shape) (p : Pat) :
    meaning u (collect x p) ↔ fits u x p := by
  induction p generalizing x with
  | pending table =>
    simp [meaning,models,collect,sat,met,readAt,solves,fits]
    cases head (act u x) <;> simp
  | both p q hp hq => simp only [collect,combineIff,hp,hq,fits]
  | unpack a b p hp =>
    rw [collect,combineIff,hp]
    simp [meaning,models,sat,solves,fits]
  | _ => simp [meaning,models,sat,collect,solves,fits]

-- The outside plan can include the subject's own equations and those of
-- guards and bodies available at this boundary. No branch-by-branch trials.
theorem infer (other : Plan) (x : Shape) (p : Pat)
    (ok : passes (combine other (collect x p)).eqs (combine other (collect x p)).tasks) :
    ∃ s, ∀ u, (meaning u other ∧ fits u x p) ↔
      ∃ v, u = act v ∘ s ∧ sat v (qualify s (combine other (collect x p)).needs) := by
  obtain ⟨s,_,h⟩ := principal ok
  refine ⟨s,fun u => ?_⟩
  rw [←compiled,←combineIff]
  exact h _ u

theorem swap (x : Shape) (p q : Pat) :
    passes (collect x (.both p q)).eqs (collect x (.both p q)).tasks ↔
    passes (collect x (.both q p)).eqs (collect x (.both q p)).tasks :=
  order List.perm_append_comm List.perm_append_comm

-- A resolved generic identity view relates its input and output without
-- supplying a head. Its component pattern can still demand evidence.
def view (a : Shape) (child : Pat) := Pat.unpack a a child

theorem transparent (s : Sub) (x a : Shape) (c : Shape → Prop) :
    fits s x (view a (.test c)) ↔ act s x = act s a ∧ c (act s x) := by
  simp [view,fits]; grind

theorem twoRoutes (s : Sub) (x l r slot : Shape) :
    fits s x (.both (.unpack x l (.bind slot)) (.unpack x r (.bind slot))) ↔
      act s l = act s slot ∧ act s r = act s slot := by
  simp [fits]

theorem rigidEvidence (t : Nat) (s : Sub) (c : Shape → Prop) :
    fits s (atom t) (.test c) ↔ c (atom t) := by simp [fits,act]
end Patterns
