import Implied.Solve
namespace ConstraintStudy
namespace Cases
open Visible Shape Link Out Project

-- 0 Vector, 1 Labelled, 2 String, 3 Char, 4 Range, 5 Nat.
-- 6 keyed Map, 7 pair. Unrecognised applications are conservatively
-- delayed here. Only well-kinded, admitted owners may be published.
def vec := app (atom 0)
def label := app (atom 1)
def keyMap (k v : Shape) := app (app (atom 6) k) v
def pair (k v : Shape) := app (app (atom 7) k) v
def item : Shape → Out
  | app (atom 0) a => found a
  | app (atom 1) a => item a
  | app (app (atom 6) k) v => found (pair k v)
  | atom 2 => found (atom 3)
  | atom 4 => found (atom 5)
  | atom _ => missing
  | s => wait s

theorem commutes (ρ : Sub) (s : Shape) : item (act ρ s) = later item ρ (item s) := by
  induction s with
  | hole => rfl
  | atom h =>
    by_cases a : h = 2
    · subst h; rfl
    by_cases b : h = 4
    · subst h; rfl
    simp [act,item,later]
  | app f a _ ih =>
    rw [item.eq_def (app f a)]
    split <;> first | rfl | contradiction | (rename_i h; cases h; first | rfl | exact ih)

def family : Family := ⟨item,commutes⟩
def c := hole 0
def t := hole 1
def u := hole 2
def v := hole 3

-- Read the solution set directly. The link is a dependency, never
-- an implicit application of an injective type constructor.
theorem preview (ρ : Sub) :
    fits family ρ (solveLinks family [(c,vec t)] [(c,t)]) ↔ ρ 0 = vec (ρ 1) := by
  rw [←exactAnswers]
  change (ρ 0 = vec (ρ 1) ∧ True) ∧ links family ρ [(c,t)] ↔ _
  constructor
  · exact fun h => h.1.1
  intro h
  refine ⟨⟨h,trivial⟩,?_⟩
  intro g m
  obtain rfl := List.mem_singleton.mp m
  change item (ρ 0) = found (ρ 1)
  rw [h]; rfl

-- A cycle after the apparent outer head is established.
theorem delegatedCycle (ρ : Sub) :
    fits family ρ (solveLinks family [(c,label t)] [(c,t)]) ↔
      ρ 0 = label (ρ 1) ∧ item (ρ 1) = found (ρ 1) := by
  rw [←exactAnswers]
  change (ρ 0 = label (ρ 1) ∧ True) ∧ links family ρ [(c,t)] ↔ _
  simp only [links,List.mem_singleton,forall_eq]
  change (ρ 0 = label (ρ 1) ∧ True) ∧ item (ρ 0) = found (ρ 1) ↔ _
  by_cases e : ρ 0 = label (ρ 1)
  · rw [e]; simp [label,item]
  · simp [e]

-- The tests inspect the computed normal equations, without choosing
-- any owner for a blocked link. Distinguish waiting from contradiction.
def read (ps : Equations) (ls : Links) : Option (List Shape × Links) :=
  match solveLinks family ps ls with
  | .failed => none
  | .residual σ rs => some ([σ 0,σ 1,σ 2,σ 3],rs)
def noLinks (ps : Equations) (ls : Links) : Bool :=
  match read ps ls with
  | some (_,[]) => true
  | _ => false
#guard read [(c,vec t)] [(c,t)] == some ([vec t,t,u,v],[])
#guard read [(c,label t)] [(c,t)] == some ([label t,t,u,v],[(t,t)])
#guard read [(c,vec (vec t))] [(c,t)] == none
#guard read [(c,label (label (vec u)))] [(c,t)] ==
  some ([label (label (vec u)),u,u,v],[])
#guard read [] [(c,t),(t,u)] == some ([c,t,u,v],[(c,t),(t,u)])
#guard read [] [(c,t),(t,c)] == some ([c,t,u,v],[(c,t),(t,c)])
#guard read [] [(c,t),(u,t)] == some ([c,t,u,v],[(c,t),(u,t)])
#guard read [] [(c,atom 5)] == some ([c,t,u,v],[(c,atom 5)])
#guard read [(c,atom 3)] [(c,t)] == none
#guard read [(c,atom 4)] [(c,t)] == some ([atom 4,atom 5,u,v],[])
#guard read [(c,keyMap u v)] [(c,t)] == some ([keyMap u v,pair u v,u,v],[])
#guard noLinks [(c,vec (vec u))] [(t,v),(c,t)]
#guard noLinks [(c,vec (vec u))] [(c,t),(t,v)]
#guard read [(c,u)] [(c,t),(u,v)] == some ([u,v,u,v],[(u,v)])
#guard read [(c,label u)] [(c,t),(u,v)] == some ([label u,v,u,v],[(u,v)])
end Cases
end ConstraintStudy
