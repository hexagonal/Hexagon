import Implied.Contexts
namespace ConstraintStudy
namespace ContextCases
open CT CT.T Contexts Contexts.Event
-- Symbols 0 Vector, 1 String, 2 Map, 3 Ticket, 4 Char,
-- 5 Box, 6 Secret, 7 Rat, 8 Nat.
-- Capabilities 0 Show, 1 Iterable, 2 Tag, 3 Financial, 4 Frac,
-- 5 Signed. The only implied member is Item of Iterable.
def base (i : Nat) : Evidence.Entry := ⟨i,fun _ => []⟩
def require (i slot c : Nat) : Evidence.Entry :=
  ⟨i,fun j => if j = slot then [c] else []⟩
def table : Evidence.DB
  | 0,0 => some (require 10 0 0)
  | 1,0 => some (base 11)
  | 2,0 => some ⟨12,fun _ => [0]⟩
  | 3,0 => some (base 13)
  | 4,0 => some (base 14)
  | 0,1 => some (base 20)
  | 1,1 => some (base 21)
  | 2,1 => some (base 22)
  | 5,2 => some (require 30 0 3)
  | 7,3 => some (base 40)
  | 7,4 => some (base 41)
  | 7,5 => some (base 42)
  | _,_ => none
def w : World := ⟨fun _ h => if h = 3 then none else Outputs.item h,table,fun _ => 1⟩
def item := proj 0
def vec := ap (con 0)
def ticket := ap (con 3)
def box := ap (con 5)
def keyMap := ap (con 2)
def saved (s : T) (c : Nat) := atUse w v (goals w s c)
def demands (s : T) (c : Nat) := (saved s c).flatMap pending

theorem ordinary (a : T) : demands (vec a) 0 = demands a 0 := by
  simp [demands,saved,goals,vec,guards,atUse,run,plan,w,root,args,table,
    Evidence.demands,require,pending]
theorem pendingF : demands (ap (v 0) (v 1)) 0 = [(ap (v 0) (v 1),0)] := rfl
theorem projected : demands (item (v 0)) 0 = [(v 0,1),(item (v 0),0)] := rfl
theorem iterated : demands (item (item (v 0))) 0 =
    [(v 0,1),(item (v 0),1),(item (item (v 0)),0)] := rfl
theorem composed : demands (ap (v 1) (item (v 0))) 0 =
    [(v 0,1),(ap (v 1) (item (v 0)),0)] := rfl
theorem erased : demands (ticket (item (v 0))) 0 = [(v 0,1)] := rfl
theorem absent : (saved (ticket (item (con 6))) 0).all check = false ∧
    (plan w (ticket (item (con 6))) 0).all check = true := ⟨rfl,rfl⟩

-- No depth-one grammar is closed under instantiation.
def tower : Nat → T → T
  | 0,t => t
  | n+1,t => item (tower n t)
theorem unbounded (n : Nat) :
    run w.fam (fun _ => item (v 0)) (tower n (v 1)) = tower (n+1) (v 0) ∧
    root (tower (n+1) (v 0)) = none := by
  induction n with
  | zero => exact ⟨rfl,rfl⟩
  | succ n ih =>
    refine ⟨?_,rfl⟩
    change project w.fam 0 (run w.fam (fun _ => item (v 0)) (tower n (v 1))) = _
    rw [ih.1]; rfl

#guard demands (item (ap (keyMap (v 2)) (v 1))) 0 == [(v 1,0)]
#guard demands (item (vec (v 0))) 0 == [(v 0,0)]
#guard demands (item (con 1)) 0 == []
#guard demands (ap (v 0) (vec (v 1))) 0 == [(ap (v 0) (vec (v 1)),0)]
#guard saved (item (item (vec (con 1)))) 0 ==
  [use 0 1 20,use 1 1 21,use 4 0 14]
end ContextCases
end ConstraintStudy
