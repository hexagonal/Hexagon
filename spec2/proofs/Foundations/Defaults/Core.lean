import Foundations.Defaults.Trace
namespace Param
-- One abstract type parameter. It can stand for a larger type, including
-- a product. Extra fixed parameters and dictionaries use the environment.
inductive Ty
  | hole | unit | bool | text | order
  | opt (a : Ty) | vec (a : Ty)
  | pair (a b : Ty) | arr (a b : Ty)
  deriving DecidableEq, Repr

def Val (A : Type) : Ty → Type
  | .hole => A
  | .unit => Unit
  | .bool => Bool
  | .text => String
  | .order => Ordering
  | .opt a => Option (Val A a)
  | .vec a => List (Val A a)
  | .pair a b => Val A a × Val A b
  | .arr a b => Val A a → Run (Val A b)

inductive Ref : List Ty → Ty → Type
  | z : Ref (t :: Γ) t
  | s : Ref Γ t → Ref (u :: Γ) t

def Env (A : Type) (Γ : List Ty) := ∀ {t : Ty}, Ref Γ t → Val A t
def nilEnv (A : Type) : Env A [] := fun {_} i => nomatch i
def push (ρ : Env A Γ) (x : Val A a) : Env A (a :: Γ) :=
  fun {_} i => match i with
    | .z => x
    | .s j => ρ j

inductive Tm : List Ty → Ty → Type
  | var : Ref Γ a → Tm Γ a
  | unit : Tm Γ .unit
  | bool : Bool → Tm Γ .bool
  | text : String → Tm Γ .text
  | order : Ordering → Tm Γ .order
  | none : Tm Γ (.opt a)
  | some : Tm Γ a → Tm Γ (.opt a)
  | maybe : Tm Γ (.opt a) → Tm Γ b → Tm (a::Γ) b → Tm Γ b
  | nil : Tm Γ (.vec a)
  | cons : Tm Γ a → Tm Γ (.vec a) → Tm Γ (.vec a)
  | uncons : Tm Γ (.vec a) → Tm Γ b → Tm (a::.vec a::Γ) b → Tm Γ b
  | pair : Tm Γ a → Tm Γ b → Tm Γ (.pair a b)
  | fst : Tm Γ (.pair a b) → Tm Γ a
  | snd : Tm Γ (.pair a b) → Tm Γ b
  | ite : Tm Γ .bool → Tm Γ a → Tm Γ a → Tm Γ a
  | let1 : Tm Γ a → Tm (a::Γ) b → Tm Γ b
  | lam : Tm (a::Γ) b → Tm Γ (.arr a b)
  | app : Tm Γ (.arr a b) → Tm Γ a → Tm Γ b
  | recFn : Tm (a::.arr a b::Γ) b → Tm Γ (.arr a b)
  | raise : Kind → Nat → Tm Γ .text → Tm Γ a
  | catchE : Tm Γ a → Kind → Nat → Tm (.text::Γ) a → Tm Γ a
  | write : Tm Γ .text → Tm Γ .unit
  | debug : Tm Γ .text → Tm Γ .unit

-- Each recursive closure is approximated by n unfoldings. All other
-- evaluation is structural, including function application.
def unroll (step : (A → Run B) → A → Run B) : Nat → A → Run B
  | 0 => fun _ => .more
  | n+1 => step (unroll step n)

def eval (dev : Bool) (depth : Nat) (ρ : Env A Γ) : Tm Γ t → Run (Val A t)
  | .var i => .ret (ρ i)
  | .unit => .ret ()
  | .bool x => .ret x
  | .text x => .ret x
  | .order x => .ret x
  | .none => .ret none
  | .some x => seqR (eval dev depth ρ x) fun v => .ret (some v)
  | .maybe x n s => seqR (eval dev depth ρ x) fun v =>
    match v with
    | none => eval dev depth ρ n
    | some a => eval dev depth (push ρ a) s
  | .nil => .ret []
  | .cons x xs => seqR (eval dev depth ρ x) fun v =>
    seqR (eval dev depth ρ xs) fun vs => .ret (v::vs)
  | .uncons x n s => seqR (eval dev depth ρ x) fun v =>
    match v with
    | [] => eval dev depth ρ n
    | z::zs => eval dev depth (push (push (a := .vec _) ρ zs) z) s
  | .pair x y => seqR (eval dev depth ρ x) fun a =>
    seqR (eval dev depth ρ y) fun b => .ret (a,b)
  | .fst x => seqR (eval dev depth ρ x) fun v => .ret v.1
  | .snd x => seqR (eval dev depth ρ x) fun v => .ret v.2
  | .ite c y n => seqR (eval dev depth ρ c) fun v =>
    match v with
    | true => eval dev depth ρ y
    | false => eval dev depth ρ n
  | .let1 x b => seqR (eval dev depth ρ x) fun v => eval dev depth (push ρ v) b
  | .lam b => .ret (fun v => eval dev depth (push ρ v) b)
  | .app f x => seqR (eval dev depth ρ f) fun k =>
    seqR (eval dev depth ρ x) fun a => k a
  | .recFn b => .ret (unroll (fun self v =>
      eval dev depth (push (push (a := .arr _ _) ρ self) v) b) depth)
  | .raise k i s => seqR (eval dev depth ρ s) fun v => .fail ⟨k,i,v⟩
  | .catchE x k i h => handle (eval dev depth ρ x) k i
      (fun msg => eval dev depth (push (a := .text) ρ msg) h)
  | .write s => seqR (eval dev depth ρ s) fun v => .emit (.write v) (.ret ())
  | .debug s => if dev then seqR (eval dev depth ρ s) fun v =>
      .emit (.diagnostic v) (.ret ()) else .ret ()
end Param
