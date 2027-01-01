import Implied.Solver
namespace ConstraintStudy
namespace Examples
open Recipe Ty Fixed

-- 0 Item, 1 Code. Fixed arity encoded by dummy arguments.
def table : Table
  | 0, 0 => some .left                                          -- Option/Vector-like
  | 0, 1 => some (.onLeft 0)                                    -- Labelled
  | 0, 2 => some (.make 0 (.onLeft 0) (.atom 0))                 -- OptionalItems
  | 0, 3 => some (.make 4 (.onLeft 0) (.onRight 0))              -- combine
  | 0, 5 => some (.atom 1)                                      -- fixed Int
  | 0, 6 => some (.make 6 (.onLeft 0) (.atom 0))                 -- grow
  | 0, 7 => some (.make 4 (.onLeft 0) (.onLeft 0))               -- twice
  | 1, 0 => some (.atom 2)
  | 0, 9 => some (.make 5 (.onLeft 0) (.atom 0))
  | 0, 8 => some (.onLeft 1)
  | _, _ => none

def atom0 := atom 0
def int := atom 1
def op (x : Ty) := node 0 x atom0
def label (x : Ty) := node 1 x atom0
def optional (x : Ty) := node 2 x atom0
def zip := node 3
def pair := node 4
def fixedInt (x : Ty) := node 5 x atom0
def grow (x : Ty) := node 6 x atom0
def dup (x : Ty) := node 7 x atom0
def item := ask 0

-- A deliberately naive order-sensitive strategy to exhibit the danger.
def pick (ps : Eqs) (pool : List Nat) (x y : Ty) : Option (Pick ps pool) :=
  match x with
  | v i => if h : i ∈ pool ∧ i ∉ vars y ∧ ((v i,y) ∈ ps ∨ (y,v i) ∈ ps)
            then some ⟨i,y,h⟩ else none
  | _ => none

def first : Policy := fun ps pool => ps.findSome? fun p =>
  (pick ps pool p.1 p.2).orElse fun _ => pick ps pool p.2 p.1

def inspect (p : Eqs) : Ty × Ty × Eqs :=
  let r := solve table first p [0,1,2,3]
  (r.sub 0,r.sub 1,r.rest)
def x := v 0
def y := v 1
def leftEq := (x,item (optional y))
def rightEq := (y,item (node 9 x atom0))
def problem := [leftEq,rightEq]
def other := [rightEq,leftEq]

#guard inspect problem == (op (item y), y, [(y,fixedInt (item y))])
#guard inspect other == (op int,fixedInt int,[])
#guard inspect [(x,op y),(y,item x)] == (op y,y,[])
#guard inspect [(x,item (optional x))] == (x,y,[(x,op (item x))])
#guard inspect [(x,item (zip y (op int)))] == (pair (item y) int,y,[])
#guard inspect [(x,item (node 8 (op int) atom0))] == (atom 2,y,[])

theorem orderTrap : problem.Perm other ∧
    (inspect problem).2.2 ≠ [] ∧ (inspect other).2.2 = [] := by
  exact ⟨List.Perm.swap _ _ _,by decide +kernel,by decide +kernel⟩

theorem forced (s : Env) :
    holds table s problem ↔ s 0 = op int ∧ s 1 = fixedInt int := by
  have eq : holds table s problem ↔
      s 0 = op (project table 0 (s 1)) ∧ s 1 = fixedInt (project table 0 (s 0)) := by
    simp only [problem,holds,List.mem_cons,List.not_mem_nil,or_false]
    constructor
    · intro h
      exact ⟨h _ (Or.inl rfl),h _ (Or.inr rfl)⟩
    · rintro ⟨a,b⟩ _ (rfl|rfl)
      · exact a
      · exact b
  rw [eq]
  constructor
  · rintro ⟨a,b⟩
    rw [b] at a
    have k : s 0 = op int := a
    rw [k] at b
    exact ⟨k,b⟩
  · rintro ⟨a,b⟩
    rw [a,b]; exact ⟨rfl,rfl⟩

-- Repeatedly giving the projected child a fresh variable reproduces
-- the same problem. All ground instances individually reduce.
def chain (i : Nat) : Eqs := [(v i,item (grow (v i)))]
def next (i : Nat) := [(v i,grow (v (i+1))),(v (i+1),item (v i))]
theorem freshLoop (i : Nat) :
    reduce table (chain i) = [(v i,grow (item (v i)))] ∧
    reduce table (map table (put i (grow (v (i+1)))) (next i)) =
      [(v (i+1),grow (item (v (i+1))))] := by
  simp [reduce,chain,next,map,put,item,grow,atom0,run,project,fill,table]
  exact ⟨by rw [crack.eq_def]; simp,by rw [crack.eq_def,crack.eq_def]; simp⟩

-- A distinction between nesting in *queries* and in *definitions*.
-- No table is used to normalise an arbitrary nested right hand side here.
def nest (f : Ty → Ty) : Nat → Ty → Ty
  | 0,t => t
  | n+1,t => f (nest f n t)

def leaves : Ty → Nat
  | node _ l r => leaves l + leaves r
  | _ => 1

theorem explosion (n : Nat) :
    leaves (project table 0 (nest dup n (op int))) = 2^n := by
  induction n with
  | zero => rfl
  | succ n ih =>
    change leaves (project table 0 (nest dup n (op int))) +
      leaves (project table 0 (nest dup n (op int))) = _
    rw [ih,Nat.pow_succ]; omega
end Examples
end ConstraintStudy
