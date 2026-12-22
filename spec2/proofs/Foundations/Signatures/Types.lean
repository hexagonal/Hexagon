import Std

namespace Short
inductive Kind | value | row | tail deriving Repr, DecidableEq
abbrev Key := Kind × String

-- Kinds are recovered from syntax. A field name is never a binder.
-- The domain of 'arrow' is one value. A signature uses a separate
-- spine of arguments, closed by 'stop' (see Headers).
inductive Ty : Kind → Type
  | var (k : Kind) (name : String) : Ty k
  | atom (name : String) : Ty .value
  | app (head : String) (body : Ty .value) : Ty .value
  | arrow (input output : Ty .value) : Ty .value
  | record (fields : Ty .row) : Ty .value
  | tuple (items : Ty .tail) : Ty .value
  | empty : Ty .row
  | field (label : String) (val : Ty .value) (rest : Ty .row) : Ty .row
  | lacks (label : String) (rest : Ty .row) : Ty .row
  | stop : Ty .tail
  | cons (val : Ty .value) (rest : Ty .tail) : Ty .tail
  deriving Repr, DecidableEq

def names : Ty k → List Key
  | .var k n => [(k,n)]
  | .atom _ | .empty | .stop => []
  | .app _ t | .record t | .tuple t | .lacks _ t => names t
  | .arrow a b | .field _ a b | .cons a b => names a ++ names b

-- Ground types are mathematical shapes. Record equality is extensional
-- in labels, so this model cannot depend on a chosen declaration order.
inductive Ground
  | atom (name : String)
  | app (head : String) (body : Ground)
  | arrow (input output : Ground)
  | record (fields : String → Option Ground)
  | tuple (items : List Ground)

abbrev Row := String → Option Ground
def Den : Kind → Type
  | .value => Ground
  | .row => Row
  | .tail => List Ground

abbrev Env := (x : Key) → Den x.1
def put (l : String) (v : Ground) (r : Row) : Row :=
  fun q => if q = l then some v else r q

def inst (e : Env) : Ty k → Den k
  | .var k n => e (k,n)
  | .atom n => Ground.atom n
  | .app n t => Ground.app n (inst e t)
  | .arrow a b => Ground.arrow (inst e a) (inst e b)
  | .record r => Ground.record (inst e r)
  | .tuple r => Ground.tuple (inst e r)
  | .empty => fun _ => none
  | .field l a b => put l (inst e a) (inst e b)
  | .lacks _ b => inst e b
  | .stop => []
  | .cons a b => inst e a :: inst e b

-- A duplicate is an invalid instantiation, even when the types agree.
-- Well-formed source additionally disallows repeated explicit labels.
def legal (e : Env) : Ty k → Prop
  | .var .. | .atom _ | .empty | .stop => True
  | .app _ t | .record t | .tuple t => legal e t
  | .arrow a b | .cons a b => legal e a ∧ legal e b
  | .field l a b => legal e a ∧ legal e b ∧ inst e b l = none
  | .lacks l b => legal e b ∧ inst e b l = none

def agree (x y : Env) (xs : List Key) := ∀ i ∈ xs, x i = y i

theorem splitNames (x y : Env) (as bs : List Key) :
    agree x y (as ++ bs) ↔ agree x y as ∧ agree x y bs := by
  simp only [agree,List.mem_append,or_imp,forall_and]

-- A field and its remainder can both be recovered, but only with lacks.
theorem cancel {l : String} {a b : Ground} {p q : Row}
    (x : p l = none) (y : q l = none) (h : put l a p = put l b q) : a = b ∧ p = q := by
  constructor
  · simpa [put] using congrFun h l
  · funext k
    by_cases e : k = l
    · subst k; exact x.trans y.symm
    · simpa [put,e] using congrFun h k

-- Inverting a valid type recovers every ordinary variable, row and tail.
-- This uses only injective constructors. An implied type is NOT an 'app'.
theorem recover (t : Ty k) (x y : Env) (hx : legal x t) (hy : legal y t)
    (eq : inst x t = inst y t) : agree x y (names t) := by
  induction t with
  | var k n => simpa [agree,names] using (show x (k,n) = y (k,n) from eq)
  | atom | empty | stop => simp [agree,names]
  | app _ _ ih => exact ih hx hy (Ground.app.inj eq).2
  | record _ ih => exact ih hx hy (Ground.record.inj eq)
  | tuple _ ih => exact ih hx hy (Ground.tuple.inj eq)
  | lacks _ _ ih => exact ih hx.1 hy.1 eq
  | arrow _ _ a b =>
    have e := Ground.arrow.inj eq
    exact (splitNames ..).mpr ⟨a hx.1 hy.1 e.1,b hx.2 hy.2 e.2⟩
  | cons _ _ a b =>
    have e := List.cons.inj eq
    exact (splitNames ..).mpr ⟨a hx.1 hy.1 e.1,b hx.2 hy.2 e.2⟩
  | field _ _ _ a b =>
    have e := cancel hx.2.2 hy.2.2 eq
    exact (splitNames ..).mpr ⟨a hx.1 hy.1 e.1,b hx.2.1 hy.2.1 e.2⟩

theorem transfer (t : Ty k) (x y : Env) (h : agree x y (names t)) :
    inst x t = inst y t ∧ (legal x t ↔ legal y t) := by
  induction t with
  | var k n => exact ⟨h (k,n) (by simp [names]),Iff.rfl⟩
  | atom | empty | stop => exact ⟨rfl,Iff.rfl⟩
  | app _ _ ih | record _ ih | tuple _ ih | lacks _ _ ih =>
    obtain ⟨e,f⟩ := ih h
    simp [inst,legal,e,f] <;> rfl
  | arrow _ _ a b | cons _ _ a b | field _ _ _ a b =>
    obtain ⟨l,r⟩ := (splitNames ..).mp h
    obtain ⟨s,u⟩ := a l
    obtain ⟨t,v⟩ := b r
    simp [inst,legal,s,t,u,v] <;> rfl
end Short
